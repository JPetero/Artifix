# Artifix decision log

This log records the decisions taken while setting up Artifix (Phase 0, 2026-10-24). Artifix is a higgsfield.ai-style studio built on Next.js 16, Auth.js magic links, MongoDB, Stripe and Cloudflare R2. It calls the Higgsfield REST API with one server-side key.

**How to read an entry.**

- **Decided** means engineering proceeds on it.
- **Needs owner input** means we build the stated default until the owner answers. Every one of these entries appears again in the checklist in §12.
- Entries are never deleted. A reversed decision gets a new entry that names the entry it supersedes.

**Evidence.** This log cites the companion docs by section rather than repeating them:

| Doc | Covers |
|---|---|
| [higgsfield-api.md](higgsfield-api.md) | Transport: auth, submit, polling, webhooks, uploads, errors, billing |
| [model-catalog.md](model-catalog.md) | Models, picker entries, pricing snapshot |
| [template-notes.md](template-notes.md) | The Studio template's code and contracts |
| [ui-inventory.md](ui-inventory.md) | Live-site UX |
| [higgsfield-model-schemas.json](higgsfield-model-schemas.json) | The 84 documented workflow schemas |

Where this log overrides one of these docs, §11 says so.

**Lead review (2026-10-25).** §13 aligns Phase 0's research defaults with the build brief. Where the brief decides something explicitly, the brief wins, and the superseded entries' Status lines point to §13. Research findings the brief could not know about are kept: documented webhook signatures, `Idempotency-Key`, `/estimate`, upload deletion after 7 days, and the public console. §12 was rewritten to hold only what the owner must supply.

**Ground rule.** We never invent an endpoint path, parameter name or enum value. Everything traces to the docs schemas, the template model files, or (for UI) the live site. §5.1 sets the precedence rule.

**Sections:**

1. [Project setup](#1-project-setup)
2. [Brand & config](#2-brand--config)
3. [Higgsfield API](#3-higgsfield-api)
4. [Model catalog](#4-model-catalog)
5. [Template vs docs](#5-template-vs-docs)
6. [UI](#6-ui)
7. [Billing & pricing](#7-billing--pricing)
8. [Security](#8-security)
9. [Process](#9-process)
10. [Template ↔ docs disagreements](#10-template--docs-disagreements)
11. [Where this log overrides companion docs](#11-where-this-log-overrides-companion-docs)
12. [Needs owner input](#12-needs-owner-input)
13. [Lead review: alignment with the build brief](#13-lead-review-alignment-with-the-build-brief)

---

## 1. Project setup

### 1.1 Move the project to a short path before Phase 1

- **Decision:** Before Phase 1, move the project out of the current session folder to a short path such as `C:\dev\artifix`, then run `git config --global core.longpaths true`.
- **Context:** The current root is about 180 characters long. In Phase 0:
  - the `git clone` needed `core.longpaths=true`;
  - PowerShell 5.1 could not handle files under this root.

  From this root, pnpm's `node_modules/.pnpm` nesting plus the `.next` caches will exceed Windows MAX_PATH. The global `core.longpaths` is currently unset (checked 2026-10-24).
- **Alternatives considered:**
  - Enable Win32 long paths system-wide. This is a system setting, and tools that ignore it still break.
  - Shorten pnpm's virtual-store directory. Fragile.
  - Move to WSL. This changes the whole toolchain.
- **Status:** Decided 2026-10-25. The owner delegated the choice; 13.20 has the folder.

### 1.2 Toolchain: Node 24 + corepack-provided pnpm, pinned by us

- **Decision:** Use the installed toolchain: Node 24.19.0, corepack 0.35.0 and Git 2.55.0. pnpm is not installed globally, so corepack provides it.
  - The template pins no pnpm version: it has no `packageManager` and no `engines` field (lockfile v9.0).
  - Our own `package.json` therefore pins an exact pnpm in `packageManager`.
  - Pick the exact pnpm 10.x version in Phase 1, after checking that it honours the template's `pnpm-workspace.yaml` `allowBuilds` map (`sharp`, `unrs-resolver`; `msw: false`). Older versions ignore that map.
  - Use Git Bash, not PowerShell 5.1, for file work until 1.1 is done.
- **Context:** The lead's note assumed the template pins pnpm, but template-notes §0 shows that it does not. The template's tests need Node ≥ 22.15 (`module.registerHooks`), which 24.19 satisfies.
- **Alternatives considered:**
  - `npm i -g pnpm`: unpinned, so it drifts per machine.
  - npm or yarn: loses the template lockfile.
- **Status:** Decided.

### 1.3 Scaffold by copying a pinned template snapshot, not `shadcn init`

- **Decision:** Do not run `shadcn init … higgsfield-ai/app-templates/studio`.
  - Copy the template at commit `2b6343a` (2026-10-16) file for file: the `studio-bare` file list plus `generation/catalog/models/`, `tsconfig.json`, `eslint.config.mjs`, `.prettierrc`, `.prettierignore`, `postcss.config.mjs` (Tailwind 4 needs it), `pnpm-workspace.yaml` (the `allowBuilds` map from 1.2), `components.json`, `lib/utils.ts` and `tests/`. None of these extra files is in `studio-bare` (template-notes §0). `models.generated.ts` is regenerated by `syncModels()`, not copied.
  - Write our own `package.json` with the template's dependency set, using `pnpm-lock.yaml` as the version reference.
  - Delete `.npmrc` (`registry=https://socket.higgsfield.xyz/npm/`, Higgsfield's internal proxy) and the `prebuild` / `registry:build` scripts.
  - Add and verify the `cn` package. `components/ui/*` imports it, but `studio-bare.dependencies` does not list it.
  - When copying may start is governed by 2.4.
- **Context:**
  - The shadcn registry resolves to GitHub's unpinned default branch and generates a `package.json` we cannot inspect.
  - The snapshot is pinned and has been reviewed (template-notes §0, §12).
  - The shadcn registry build serves no purpose in Artifix.
- **Alternatives considered:**
  - `shadcn init` pinned with `#ref`: the scaffold output is still unverified, and it has the same license issue.
  - A clean-room rebuild (see 2.4).
- **Status:** Superseded by 13.1 (run the brief's scaffold command, then diff it against this snapshot).

### 1.4 Reference material in `_reference/`, schemas in `docs/`

- **Decision:** `_reference/` is gitignored and read-only. It holds depth-1 clones taken on 2026-10-24:

  | Repo | Commit | Commit date |
  |---|---|---|
  | app-templates | `2b6343a` | 2026-10-16 |
  | higgsfield-js | `662b962` | 2026-10-23 |
  | higgsfield-client | `aefd1ca` | 2026-09-17 |
  | cli | `fd21e7c` | 2026-10-17 |
  | skills | `f83af0b` | 2026-09-26 |

  It also holds a mirror of docs.higgsfield.ai: `llms-full.txt` split into 154 page files, plus `openapi.json` and `llms.txt`.

  `docs/higgsfield-model-schemas.json` stays in `docs/`. It is a machine extraction of all 84 documented model workflow schemas, and it is the catalog's ground truth for Phase 4. Regenerate it when the docs change (9.3).
- **Context:** Every path, parameter and enum must trace to these sources. Keeping the clones out of git avoids redistributing unlicensed code (2.4).
- **Alternatives considered:**
  - Git submodules: heavier on Windows, and they still publish a dependency on unlicensed code.
  - Vendoring the code into the repo: license problem.
- **Status:** Decided.

### 1.5 Initialise the repository after the move

- **Decision:** The root is not a git repository yet. Run `git init` at the start of Phase 1, after 1.1. The existing `.gitignore` already excludes `_reference/`, `node_modules/` and `.env*`, and keeps `.env.example`.
- **Context:** Initialising before the move would bake the long path into the first clone's tooling.
- **Alternatives considered:** Initialise now and move later. Possible, but it gains nothing.
- **Status:** Decided.

### 1.6 Screenshot tooling lives outside the project

- **Decision:** The `docs/screens` captures (203 PNGs: 180 viewport and section shots plus 23 `--full` page shots; 162 of the viewport shots have a `.json` outline and a `.txt` text dump, while 18 section shots and the full-page shots have none) were taken with playwright-core driving the system Microsoft Edge in headless mode, from a tool folder outside the project (`%TEMP%\artifix-pw`, which holds `shot.mjs` and `extract-schemas.mjs`).
  - Cookies were declined. A late second banner was hidden with `display:none`; it was never accepted.
  - Nothing was typed, no form was submitted and nothing was signed into.
  - Full Playwright becomes a dev dependency in Phase 8, for E2E tests.
- **Context:** This keeps capture dependencies out of the app. The conduct rules protect the live site and our own accounts.
- **Alternatives considered:**
  - Add Playwright to the project now: a premature dependency.
  - Take screenshots by hand: no computed styles.
- **Status:** Decided.

### 1.7 Hosting and service accounts

- **Decision:** Build against environment variables only, with no provider-specific code, until the owner names the services:
  - a host with a public HTTPS origin, which becomes `APP_PUBLIC_URL` (2.6) and makes `hf_webhook` possible (3.5, 3.6);
  - MongoDB with a replica set (Atlas, or a single-node replica set locally), because the credit ledger needs transactions (7.2);
  - Stripe, test mode first (7.7);
  - a Cloudflare R2 bucket and its public media domain (3.9, 3.10);
  - Resend for magic links (2.2).
- **Context:** None of these accounts exists yet, and we never sign in to them on the owner's behalf (9.2). Until the host exists, completion tracking runs on the reconciler alone.
- **Alternatives considered:** Pick a host ourselves. It would need the owner's account and billing anyway.
- **Status:** Superseded by 13.6 (Vercel and Atlas, as in the brief). Creating the accounts is an owner action (§12).

---

## 2. Brand & config

### 2.1 Brand configuration values

- **Decision:** These values were normalized from the brief:

  | Key | Given | Used | Note |
  |---|---|---|---|
  | `BRAND_NAME` | Artifix | `Artifix` | |
  | Product display name | n/a | `Artifix Studio` | The given `APP_SLUG` text becomes the display name |
  | `APP_SLUG` / package name / `MONGODB_DB` | "Artifix Studio" | `artifix-studio` | The given value is not a valid slug |
  | `PRODUCTION_URL` | artifix.ai | `https://artifix.ai` | |
  | `EMAIL_FROM` | `Artifix<login@artifix.studio` (malformed) | `Artifix <login@artifix.studio>` | Domain question in 2.2 |
  | Support address | support@artifix.ai | `support@artifix.ai` | |
  | `CREDIT_MARKUP` | 1.5 | `1.5` | Default |
  | `CREDIT_USD_VALUE` | 0.01 | `0.01` | Default. The USD value of one credit; see 7.1 |

- **Context:** The brief's raw values could not be used as given.
- **Alternatives considered:** None. These are normalizations, not choices.
- **Status:** Decided. The exceptions are 2.2 and the rounding rules in 7.1.

### 2.2 Email sender domain

- **Decision:** Ship `EMAIL_FROM = Artifix <login@artifix.studio>` as given until the owner confirms it.
- **Context:** The sender domain `artifix.studio` differs from `artifix.ai`, which the site and `support@artifix.ai` use. Magic links only work if the sending domain is verified in Resend. A second domain in sign-in mail also costs deliverability and user trust.
- **Alternatives considered:** `login@artifix.ai`, so one domain is used everywhere. That needs artifix.ai verified in Resend.
- **Status:** Superseded by 13.20: `Artifix <login@artifix.ai>`.

### 2.3 Accent colour: lime by default

- **Decision:** The accent is lime `#d1fe17`.
- **Context:**
  - The plan's mission paragraph says "dark UI with a cerulean accent".
  - The plan's §1d and §9, the live site, and the template's Quanta `--primary` (lime-500) all use lime `#d1fe17`.
  - We default to lime because §9 is more specific and matches the tokens we inherit.
  - Colours are tokens on `:root`, so switching later is a token change, not a refactor.
- **Alternatives considered:** Cerulean. It needs an exact hex value plus a full tint scale like the lime-alpha set, and none of that exists yet. It would also need matching CTA gloss and bevel colours.
- **Status:** Superseded by 13.20. The owner chose cerulean.

### 2.4 Template license and attribution

- **Decision:** Treat the template as all rights reserved.
  - Re-checked 2026-10-24: there is no LICENSE or COPYING file in the working tree or in git HEAD, `package.json` has no `license` field, and it sets `"private": true`.
  - The Quanta tokens are "vendored from @higgsfield/quanta". The icons in `public/model-icons` are third-party trademarks.
  - Default: copy files with an attribution header comment on each, and keep a provenance list (our file → template path at `2b6343a`) so any part can be swapped out.
  - Launch is blocked until the owner holds written permission from Higgsfield, or until we have replaced the copied code, tokens and icons.
  - Re-check the license before launch.
- **Context:** The sibling repos are licensed (cli, skills and higgsfield-js are MIT; higgsfield-client is Apache-2.0), but the template is not. Public visibility on GitHub grants no reuse rights (template-notes §10).
- **Alternatives considered:**
  - A clean-room reimplementation from template-notes: slower, but it removes the risk.
  - Copy nothing until permission arrives: blocks Phase 1.
- **Status:** Superseded by 13.2. The brief already decides this: use the template with attribution, and re-check for a LICENSE before launch.

### 2.5 Never copy Higgsfield's identity

- **Decision:**
  - We copy layout, information architecture, interaction patterns and token structure only.
  - We never copy Higgsfield's name, logo, wordmarks, brand art, media, testimonials, model counts, prices or marketing copy.
  - We never brand a model "GPT". Marketing Studio Image 2.5 Flare and Sunburst keep their docs names.
  - The template placeholders are replaced: `/presets/placeholder-*.svg`, the `TEMPLATES` list, the `NoModels` copy and the "Studio" metadata.
- **Context:** ui-inventory §1. The template's definition of done requires real copy and media.
- **Alternatives considered:** None acceptable.
- **Status:** Decided. Launch media is covered by 6.15.

### 2.6 Environment variables

- **Decision:**
  - **Server-only Higgsfield config:**
    - `HF_API_BASE_URL` (default `https://api.higgsfield.ai`)
    - `HF_API_KEY_ID`
    - `HF_API_KEY_SECRET`
    - `HF_WEBHOOK_SECRET` (`whsec_…`)
    - `HF_MAX_CONCURRENCY`
    - optional `HF_EXPIRES_AFTER_SECONDS` (≥ 3600, unset at launch)
  - **`APP_PUBLIC_URL`:** the deployment's public HTTPS origin, used to build webhook URLs. It equals `PRODUCTION_URL` in production and is unset in local development, which disables `hf_webhook` (3.5).
  - **Also:** the brand values from 2.1, and the Auth.js, MongoDB, Stripe, R2 and Resend credentials.
  - **Only `.env.example` is committed.**
  - **Keys:** development and production use separate Higgsfield keys.
- **Context:** higgsfield-api.md §2 and §20. The docs say to keep credentials server-side and to use separate keys per environment. The template instead reads a per-user cookie key.
- **Alternatives considered:** One key for every environment, which the docs advise against.
- **Status:** The variable names are superseded by 13.3, which keeps the brief's §11 names. The keys come from the owner (§12).

---

## 3. Higgsfield API

### 3.1 A thin fetch client in `lib/higgsfield/`, not `@higgsfield/client`

- **Decision:** Build a thin `fetch` client in `lib/higgsfield/`:

  | File | Contents |
  |---|---|
  | `client.ts` | `submit`, `status`, `cancel`, `deleteRequest`, `estimate`, `createUpload` |
  | `errors.ts` | Error type and retry classification |
  | `types.ts` | Docs-derived types |
  | `webhook.ts` | Webhook verification |
  | `poll.ts` | Polling cadence |

  The only new dependency is `standardwebhooks`.
- **Context:** The SDKs are unsafe for production:
  - TS SDK v2 0.2.6 has only `subscribe()`.
  - It retries every HTTP error, including submit POSTs and 4xx/429 responses, with no idempotency key and ignoring `Retry-After`. That can create duplicate billed generations.
  - It stops polling after 5 minutes and never treats `canceled` as terminal.
  - The Python SDK also retries submit POSTs without a key.

  The template already uses a thin client (higgsfield-api.md §19).
- **Alternatives considered:**
  - The TS SDK v2: unsafe retries, and no cancel, upload or estimate.
  - Wrapping the SDK with our own retry layer: we would still fight its interceptor.
- **Status:** Decided.

### 3.2 Base URL and auth header

- **Decision:** All calls go to `HF_API_BASE_URL` (default `https://api.higgsfield.ai`). The header `Authorization: Key ${HF_API_KEY_ID}:${HF_API_KEY_SECRET}` is built once, keeping the template's header-injection guard (`/[^\x21-\x7E]/`). We never use Bearer or the legacy `hf-api-key` / `hf-secret` headers.

  Two corrections to earlier assumptions:
  - The build plan said the template uses `platform.higgsfield.ai`. It uses `api.higgsfield.ai`.
  - The template links to `open.higgsfield.ai/api-keys`, and the docs to console.higgsfield.ai. console.higgsfield.ai 301-redirects to open.higgsfield.ai (checked 2026-10-24), so both point at the same console.
- **Context:** Sources are the authentication and headers pages and `openapi.json` `securitySchemes`. The template sends `Key <one pasted key>`.
- **Alternatives considered:** None. The format is documented.
- **Status:** Decided.

### 3.3 Idempotency: one key per generation intent, reused on every retry

- **Decision:**
  - Each generation document gets a lower-case UUIDv4 when it is created in MongoDB, before the first POST.
  - That UUID is both our run id (`RunRecord.id`) and the `Idempotency-Key`. This satisfies template-notes §12 ("Idempotency-Key = run id") and higgsfield-api §15 (a UUIDv4 created at document creation).
  - We persist the exact serialized body, the webhook URL and the `Hf-Expires-After` value, so every retry is byte-identical.
  - We never mint a new key automatically, including after a `422` mismatch, which raises an internal bug alert instead.
  - A user's "regenerate" is a new intent, so it gets a new document and a new key.
- **Context:** The fingerprint covers the endpoint, the body, `hf_webhook` and `Hf-Expires-After`. A replay returns the original `request_id` and is free. The TTL is not documented.
- **Alternatives considered:** A key per HTTP attempt, which defeats deduplication. No key at all, which is the template's behaviour and unsafe.
- **Status:** Decided.

### 3.4 Submit retry policy

- **Decision:**
  - **Retry:** network errors, timeouts, and `500`, `502`, `503` and `504` responses (including `admission_control_unavailable`). Use exponential backoff of 1 s, 2 s and 4 s with jitter, at most 4 attempts within 60 s, always with the same key.
  - **On `429`:** sleep for `Retry-After`, then resend with the same key.
  - **Never retry** `400`, `401`, `403`, `404`, `409`, `422` or `423`.
  - **When the deadline passes:** the job stays in `submitting`, and the reconciler retries it later with the same key.
  - The retry matrices for status, cancel, delete, upload and estimate are in higgsfield-api.md §14.
- **Context:** This follows the documented safe retry policy (concepts/errors and enterprise/reliability-and-support).
- **Alternatives considered:** Plain backoff on `429`, which the docs reject. Client-side retries in the browser, which would put credentials in the wrong place.
- **Status:** Decided.

### 3.5 Completion tracking: webhooks first, a reconciler as fallback, and the browser polls only us

- **Decision:**
  - **Webhooks** are the primary completion signal.
  - **A server reconciler** polls every non-terminal job on the documented cadence: start at 2 s, multiply by 1.5, cap at 10 s, add 0–0.5 s of jitter.
  - **On a `401` while polling:** alert operators.
  - **On a `404` while polling:** mark the job lost and alert.
  - **The browser never calls Higgsfield.** ~~The template's `poll.ts` batching stays (one `getGenerationStatuses` server action per tick).~~ Superseded by 13.5: the browser polls `GET /api/generations/status` every 3–4 s and never polls through a server action.
  - **Client deadline:** reaching it stops the browser's polling but no longer marks the run failed; only the server decides terminal states.
  - **Local development:** `hf_webhook` is omitted, because private URLs are rejected, so local runs rely on the reconciler.
- **Context:**
  - The docs recommend webhooks plus polling for recovery.
  - No webhook is documented for `canceled` (only `completed`, `failed` and `nsfw` are listed), and none is sent after a request's data is deleted.
  - The template polls a fixed 4 s, has a 10- or 15-minute deadline that fails the run, and uses no webhooks.
- **Alternatives considered:**
  - Polling only: more traffic and slower completion.
  - Webhooks only: canceled and lost deliveries would leave jobs stuck.
- **Status:** Decided.

### 3.6 Webhook URL

- **Decision:** The webhook URL is `${APP_PUBLIC_URL}/api/webhooks/higgsfield?gen=<generationId>`.
  - It is fixed per generation, because it is part of the idempotency fingerprint.
  - `gen` is only a lookup hint for when the submit response was lost. The handler always cross-checks it against `request_id`.
- **Context:** Webhook URLs must be HTTPS, resolve only to public IPs and contain no credentials. Otherwise the submit is rejected (enterprise/webhook-security). The status code for that rejection is not documented.
- **Alternatives considered:** One global URL with no hint. It works, but it cannot recover a submit whose response was lost.
- **Status:** Superseded by 13.4 (the brief's `gid` plus HMAC-token URL, together with signature verification).

### 3.7 Webhook handler

- **Decision:** The handler is a Node-runtime route.
  - It verifies the raw body with `standardwebhooks`: HMAC-SHA256 over `{webhook-id}.{webhook-timestamp}.{raw body}`, with a 5-minute tolerance.
  - Once the signing secret is set, it rejects unsigned deliveries. The secret lives in `HF_WEBHOOK_SIGNING_SECRET` (13.3). 13.4 gives the handler order, the token check and the mandatory status re-fetch.
  - It validates the envelope, which carries media under `payload`.
  - It inserts the event under a unique index on `webhook-id`. A duplicate gets `2xx`.
  - It applies an idempotent state transition and queues the R2 copy separately, so it can answer `2xx` within 10 s.
  - It returns `5xx` only for transient failures on our side, because Higgsfield never retries a `4xx`.
- **Context:** higgsfield-api.md §10–11. The plan assumed webhooks were unsigned; they are signed with Standard Webhooks for every account.
- **Alternatives considered:** The legacy `X-Webhook-Secret-Key` header, which is being retired. Not verifying at all, which is unsafe.
- **Status:** Decided.

### 3.8 Reveal the webhook signing secret before launch

- **Decision:** Before launch, an org admin reveals the webhook signing secret in Console → Settings. It goes into the secrets manager as `HF_WEBHOOK_SIGNING_SECRET` (13.3). To rotate, swap the environment value within the 24 hours during which both secrets sign.
- **Context:** The secret is created the first time it is revealed, and **deliveries are unsigned until then**. There is one secret per account, and only org admins can reveal or rotate it.
- **Alternatives considered:** Running without a secret, which means accepting unsigned deliveries. Not acceptable in production.
- **Status:** Owner action before launch (13.17, §12).

### 3.9 Retention: copy outputs to R2 on completion

- **Decision:**
  - On `completed`, copy every output to R2 at once, tracking the copy state per output. Expiry and `expires_at` are respected.
  - Do not send `Hf-Expires-After` at launch. The 7-day default leaves the most recovery margin. `HF_EXPIRES_AFTER_SECONDS` stays available as a knob that is persisted per generation.
  - Call `DELETE /requests/{id}` when a user deletes a generation or their account (8.8).
- **Context:**
  - Data is kept 7 days after the request finishes; `expires_at` is authoritative, because the docs' wording varies.
  - After expiry the URLs stop working.
  - The template keeps Higgsfield URLs in IndexedDB as if they were permanent.
- **Alternatives considered:**
  - Serve Higgsfield URLs directly: they break after 7 days.
  - Copy lazily on first view: risks losing outputs nobody opened.
- **Status:** Decided.

### 3.10 Uploads: R2 is the asset store, Higgsfield's presign is the fallback

- **Decision:**
  - **Browser upload:** keep the template's `app/api/upload` ticket contract (`{upload_url, public_url, content_type, upload_headers}`) and its browser PUT (every returned header, `credentials: "omit"`). The ticket becomes an R2 presigned PUT that is session-gated, scoped to the user and recorded in MongoDB.
  - **Model inputs:** sent as HTTPS URLs to R2 objects we issued, with an expiry that outlives the queue.
  - **Fallback:** if a model cannot fetch from R2, the server re-uploads the file through `POST /files/generate-upload-url` and PUTs it with every `upload_headers` entry. This happens server-side, so browser CORS on Higgsfield storage never matters.
  - **Allowed types:** the documented MIME allowlist (image/jpeg, image/jpg, image/png, image/webp, image/gif, audio/wav, audio/x-wav, video/mp4). The documented extra inputs that cannot go through Higgsfield's presign (Wan 3.0 MP3 audio and document references) go to R2 only.
  - **Size caps:** our own policy, because Higgsfield documents none.
- **Context:**
  - Higgsfield's upload URLs expire after 1 hour, carry `x-amz-tagging: retention=temporary`, and the files are deleted within 7 days. They cannot back a persistent asset library.
  - The docs use the presigned upload only when input media is "not already available through a public HTTPS URL" (concepts/file-uploads), so any public HTTPS input URL is the documented norm.
  - Keeping the ticket contract leaves `generation/upload.ts` and its tests unchanged.
- **Alternatives considered:**
  - Higgsfield's presign as the primary path (higgsfield-api §20.7): the library would vanish after 7 days.
  - Mirroring to R2 only when an input is reused: more moving parts.
- **Status:** Decided. Verify, once the dev key exists, that R2 URLs are accepted (open question 7 in higgsfield-api.md §22).

### 3.11 Parse statuses and webhooks leniently, and normalize the outputs

- **Decision:** Status and webhook bodies are parsed leniently and normalized into one output list:
  - `images[]`, keeping `index`;
  - `video`, `audio` and `audios[]`;
  - extra artifacts (`zip`, `mov`, `jsx`, `fbx`, `ply`) kept raw;
  - batch `errors[]`;
  - `expires_at`.

  Unknown statuses are treated as non-terminal and raise an alert.

  Soul ID training (`POST /v1/custom-references`, then poll `GET /v1/custom-references/{id}`, with states that include `not_ready`) has its own lifecycle and does not go through the `/requests` client. The template's `mapQueued` would throw on its receipt, because it requires a `request_id`.
- **Context:** `openapi.json` declares `MediaOutput` with only `url` and `additionalProperties:false`, but webhook payloads also carry `content_type`, and Ads Studio images carry `index`. The template keeps only `images[].url`, `video.url` and `error`.
- **Alternatives considered:** Strict schema validation, which would reject documented payloads.
- **Status:** Decided.

### 3.12 Errors and operator alerts

- **Decision:**
  - Parse `detail` whether it is a string, a validation list or an object, and read the top-level `code` on `403`.
  - Show validation lists as readable field messages instead of "Platform request failed (422)".
  - `401` and the key errors `api_key_expired` / `api_key_disabled` page the operator and show users a neutral "service unavailable", never "your key".
  - A `403` for insufficient balance is treated as a platform outage (7.5).
  - `423` means the model is temporarily blocked: the model is marked unavailable.
  - Log `X-Correlation-ID` with `request_id` on every call.
- **Context:** higgsfield-api.md §13. The template maps `401` and `403` to "rejected your API key", which is wrong for a server key.
- **Alternatives considered:** The SDK's mapping of every `403` to `NotEnoughCreditsError`. That is misleading, because expired and disabled keys also return `403`.
- **Status:** Decided.

### 3.13 Cancel and delete

- **Decision:**
  - **Cancel:** POST to the stored `cancel_url` with no body.
    - `202`: mark the run canceled and release the credits.
    - `400`: show "already started" and keep tracking the run.
    - A run still in our own queue (3.15) is canceled locally, without a Higgsfield call.
  - **Delete:** `DELETE /requests/{id}` when a user deletes a run (3.9). It is idempotent:
    - `404` counts as done;
    - `409` means the request is still running, so cancel it or wait;
    - `503` is retried with backoff.
- **Context:** Cancel works only while every job in the request is still queued. The template contract says Generate and Cancel both reach the platform, and must not become "stop polling".
- **Alternatives considered:** Treat cancel as "stop polling", which the template forbids and which still bills.
- **Status:** Decided.

### 3.14 Supporting GET endpoints run through server routes

- **Decision:** Our server proxies the documented lookup endpoints with the server key, caches the results, and returns only display fields:

  | Lookup | Endpoint |
  |---|---|
  | Soul 2.0 styles | `GET /v1/text2image/soul-styles/v2` |
  | Soul Standard styles | `GET /v1/text2image/soul-styles` |
  | Marketing Studio presets | `GET /marketing-studio/image/presets` |
  | Genjutsu Restyle presets | `GET /models/higgsfield/genjutsu/restyle/v1.0/presets` |

  We never call the undocumented `GET /v1/custom-references/list` (JS SDK only), or the console's internal `dash.higgsfield.ai` routes.
- **Context:** model-catalog §3.5. The key must stay on the server.
- **Alternatives considered:** Calling the endpoints from the browser, which would expose the key.
- **Status:** Decided.

### 3.15 Concurrency on a shared key

- **Decision:**
  - A global submit semaphore is sized from the Console concurrency (`HF_MAX_CONCURRENCY` plus a small queue headroom).
  - Each user has an in-flight cap in MongoDB.
  - Jobs beyond either limit wait in our own queue, so Higgsfield should never return `429 account_queue_full`.
  - Polling is kept separate from submission concurrency.
- **Context:**
  - All users share one key, so one user could fill the account queue and trigger `429` for everyone.
  - Requests above the concurrency limit are queued by Higgsfield, not rejected.
  - Successful responses carry no rate-limit headers.
- **Alternatives considered:** Relying on Higgsfield's queue alone. It makes failures account-wide.
- **Status:** Decided. The sizing waits on the Console values (3.17).

### 3.16 One `/estimate` call per generation endpoint to check account access

- **Decision:** When the dev key arrives, run one `POST /estimate/{path}` with a minimal valid body for each of the 83 generation workflows, and record the results in model-catalog.md. This generates nothing. Check these first:
  - Soul Cinema;
  - Genjutsu Restyle (both are missing from the public console list);
  - Ads Studio.

  Soul ID training (`POST /v1/custom-references`) is not a generation endpoint and has no documented estimate route, so its access is confirmed only by the first real training on the Characters page.
- **Context:** "Live" means documented, not yet confirmed for our account. A model unavailable to the account can return `404`, `423` or `503` (authentication page). The docs do not say whether `/estimate` applies the same access check, so an estimate that succeeds is a strong hint, not proof; the first real generation per model is the final check.
- **Alternatives considered:** Test generations, which cost money.
- **Status:** Decided. It needs the key from 3.17.

### 3.17 What we need from the owner's Higgsfield account

- **Decision:** The owner provides, through the secrets manager and never pasted into chat or the repo:
  - separate dev and prod API keys (key id plus secret);
  - the account concurrency and per-model limits, and the queue limit if it is shown;
  - confirmation that the Console training opt-out is on (8.8).

  We do not sign in to the owner's Console.
- **Context:** Key management and Console settings are owner actions. In an organization, only admins manage keys and the webhook secret.
- **Alternatives considered:** None.
- **Status:** Owner actions, listed by phase in §12 (13.17).

---

## 4. Model catalog

### 4.1 Ground truth and the catalog layer

- **Decision:**
  - **Kept from the template:** the `ModelEntry` type, one file per model family, `scripts/sync-models.mjs` and the generated barrel (never hand-edit `models.generated.ts`).
  - **From the docs:** every path, parameter, enum, range, default and limit comes from `docs/higgsfield-model-schemas.json`, through per-family `toPlatform` mappers that send only declared fields.
  - **Dropped:** the generic `imageModel()` / `videoModel()` defaults and `mapByPaths` are not used for any shipped entry.
- **Context:** The template's generic defaults send undeclared parameters or invalid values to about 20 models. Only these entries match the docs:
  - Soul 2.0 and Soul Cinema;
  - Seedance 2.0 base;
  - Seedance 2.5, including edit and extend;
  - Kling 3.0 turbo, std, pro and 4k.

  (model-catalog §5; template-notes §5.)
- **Alternatives considered:** Patch the template entries in place. The defects are structural (see the table in §10), so this was rejected.
- **Status:** Decided.

### 4.2 What ships: 84 Live workflows behind 37 picker entries and 2 pages

- **Decision:** Ship all 84 documented workflows: 17 image (16 generators plus Soul ID training) and 67 video. They sit behind 37 unique picker entries:

  | Tab | Entries |
  |---|---|
  | Image | 10 |
  | Video → Create Video | 21 |
  | Video → Edit Video | 4 |
  | Video → Motion Control | 3 (Genjutsu also appears under Edit Video; it is counted once) |

  ~~Two dedicated pages sit outside the picker: Ads Studio and Characters (Soul ID).~~ Superseded by 13.9: Ads Studio becomes an Image picker entry (11 Image entries), and Soul ID training moves to v2, so v1 ships 83 documented workflows. The template covers only 51 of the 84 workflows; we add the missing 33. 13.10 adds the console-documented models.
- **Context:** See model-catalog §1.1 and §4.1. Account access is still to be confirmed (3.16).
- **Alternatives considered:** Ship only the template's 38 entries, which would leave 33 documented workflows unreachable and keep broken bodies.
- **Status:** Decided.

### 4.3 Template-only paths stay off behind an allowlist

- **Decision:** The 5 template entries that use undocumented REST paths ship as model files behind an explicit allowlist that is off by default:
  - DoP Lite: `higgsfield-ai/dop/lite`
  - Flux 2: `flux-2-pro`
  - Flux 3: `blackforestlabs/flux-3/{text,image}-to-video`
  - Seedance 2.0 Fast: `bytedance/seedance-2.0/fast/*`
  - Seedance 2.0 Mini: `bytedance/seedance-2.0/mini/*`

  That is 10 paths. An entry is enabled only after the owner confirms the path and its schema for our account.
- **Context:** The template's AGENTS.md says to "preserve every installed model" and keep unverified ones visible. That conflicts with our rule never to send an undocumented path. Our rule wins, because this is API behaviour.
- **Alternatives considered:**
  - Delete the files: we would lose the evidence and the UI patterns.
  - Keep them visible: we might send invented endpoints.
- **Status:** Superseded by 13.11. We verify these paths ourselves, with `/estimate` and a schema source.

### 4.4 Unverified, Not-in-API and live-only items stay out

- **Decision:** These stay out of the picker:
  - the 52 Unverified items, including console-only ids such as Kling 4.0 (×4), Genjutsu Lite (×2), AI Influencer, Soul 2.0 image-to-image and Higgsfield Katana;
  - the 15 Not-in-API items;
  - the live-only tiers: Grok Imagine 1.5 Lite, MiniMax H3 Max, Hailuo 2.3 Fast, Seedance 2.5 Draft, Google Veo 3.1 Fast and Gemini Omni Flash 1.1 Extend (model-catalog U29–U31, U36–U37), plus Seedance 2.0 Fast and Mini, which are Template-only (4.3).

  CLI names such as `nano_banana_2` are job-set types of a different API and are never mapped to REST paths. Kling 4.0 tops the watch list (9.5).
- **Context:** The console shows a schema for Kling 4.0, but the docs do not document it (model-catalog §6.2).
- **Alternatives considered:** Ship console-only ids using the console's input schema. Undocumented, so rejected.
- **Status:** Partly superseded by 13.10. The console ids (Kling 4.0 ×4, Genjutsu Lite ×2, AI Influencer, Soul 2.0 image-to-image) have official console model docs, so they become Console-documented. The rest of this entry stands.

### 4.5 Picker grouping

- **Decision:** Follow model-catalog §4.1:

  | Family | Grouping |
  |---|---|
  | Soul | 3 entries (2.0, Cinema, Standard) |
  | Marketing Studio Image | 1 entry with a Version select |
  | Recraft V4.1 | 2 entries (V4.1 and Utility), each with a 1K/2K select that picks the standard or Pro path |
  | Qwen Image 3 | 1 entry that routes to `/edit` when references are attached |
  | Kling 3.0 | 1 entry with a Standard/Pro/4K tier select that picks the path segment, plus a separate Kling 3.0 Turbo entry |
  | Kling 2.5 Turbo | 1 entry with a tier select |
  | Seedance 2.5 | Extend Video is a sub-mode of Create Video |
  | Video → Edit Video | Seedance 2.5 Edit, Kling O3 Edit, Kling Omni Edit and Genjutsu |
  | Video → Motion Control | Kling 3.0 and Kling 2.6 Motion Control, plus Genjutsu motion transfer |
  | HappyHorse 1.0 / 1.1 | Separate entries |
  | LTX-2.5 Fast / Pro | Separate entries |
  | Ads Studio, Soul ID | Dedicated pages |

  Tier and version selects are UI-only. They choose among documented paths inside a custom `toPlatform`, which is the template's own pattern (as in `mapSeedance`), and they are never sent as API fields.
- **Context:** This mirrors the live picker where the docs allow it. Field sets that differ between workflows force separate entries (Turbo, LTX, HappyHorse defaults).
- **Alternatives considered:** One entry per workflow, as the template does for Kling tiers. That gives a noisy picker of 84 rows.
- **Status:** Decided.

### 4.6 Input rules for every entry

- **Decision:** Apply model-catalog §4.1 rules 1–13. In short:
  1. Settings are scoped to the active workflow. Values are clamped or reset when the mode changes, and absent fields are never sent.
  2. Optional fields with no default are omitted until the user picks one. These enums get an "Auto" or "None" first option.
  3. Seeds are a number input with a randomize button. An empty seed is omitted, never sent as `null`.
  4. Single-value enums are hidden and sent at their documented value.
  5. Integer enums are sent as JSON numbers.
  6. `sound` (on/off) and `keep_original_sound` (yes/no) are drawn as switches but always sent as the documented strings.
  7. The prompt requirement and the documented length limits are enforced in the UI **and** on the server.
  8. An end frame needs a start frame, and frames and reference arrays are never mixed. The end-frame field name is per family:
     - `last_image_url` for Kling 3.0;
     - `last_frame_url` for Kling O3 and Omni;
     - `end_image_url` for Seedance, Wan 2.7 / 3.0, MiniMax H3, LTX-2.5 and PixVerse V6.
  9. Empty arrays are omitted.
  10. Kling `elements` are hidden in v1 (4.10).
  11. The documented per-kind media limits are enforced (for example, Seedance 2.5 accepts 30 images, 10 videos and 10 audio files, not the site's "up to 50").
  12. Every output item is stored, not only `images[0]`.
  13. Badges appear only where a source supports them (4.7).
- **Context:** Per-family research found the same defects again and again (model-catalog §5.3).
- **Alternatives considered:** Per-family ad-hoc rules, which is how the defects arose.
- **Status:** Decided.

### 4.7 Names, aliases and badges

- **Decision:**
  - **Names:** docs names by default, with live-site and template names as search aliases. The exceptions are "Soul 2.0" (docs: "SOUL V2") and "Soul Standard" (docs: "SOUL"). Grok keeps "Grok Image 2.0", with "Grok Imagine 2.0" as an alias.
  - **Badges** come only from a live-site tag, a documented 4K field or a documented native-audio default:
    - TOP: Soul 2.0, Soul Cinema, Seedance 2.5, and Kling 3.0 (a judgement call);
    - NEW: Seedance 2.5 and Genjutsu;
    - FAST: Z-Image Turbo, Kling 3.0 Turbo, Kling 2.5 Turbo and LTX Fast;
    - AUDIO and 4K: per model-catalog §4.1.

    Badges are catalog metadata, never hard-coded in the nav.
- **Context:** Docs names are stable and traceable, while live names drift (for example, "GPT Image 2.5 Flare" for Marketing Studio Image 2.5 Flare).
- **Alternatives considered:** Live-site names. Some of them imply other vendors' products.
- **Status:** Decided. 13.12 confirms the Kling 3.0 TOP badge.

### 4.8 Default models and default values

- **Decision:**
  - **Default Image model:** Soul 2.0, which is first in picker order.
  - **Default Video model:** Seedance 2.5, the live default.
  - **Marketing Studio Image** defaults to version 2.5 Flare, a judgement call: it has the widest quality range and is the renderer named for Ads Studio.
  - **Seedance 2.5 resolution** defaults to the API's 720p and is always sent explicitly. The live UI preselects 1080p.
  - **Soul resolution labels** stay 720p and 1080p as documented, not the site's "1.5K" and "2K".
- **Context:**
  - The live image default (`gpt_image_2`) has no REST path.
  - Defaults change both cost and first impressions.
  - The docs set no default version for Marketing Studio Image.
- **Alternatives considered:**
  - For Image: Marketing Studio Image 2.0 Alpha, whose controls match the live default.
  - For Seedance 2.5: 1080p, for live parity at higher cost.
- **Status:** Decided by 13.12: 720p, version 2.5 Flare, and the documented Soul labels.

### 4.9 Audio stays hidden until a documented audio endpoint exists

- **Decision:**
  - The Audio nav item and the `/audio` route stay hidden in v1, with no inert controls.
  - The `Surface` type, the status parser (`audio`, `audios[]`) and the audio UI pieces are built, so enabling Audio is a catalog change.
  - Native sound from video models (`generate_audio`, `sound`) ships as normal.
- **Context:**
  - The docs (2026-10-24) document 84 workflows, 17 image and 67 video, and **no** audio model.
  - The public console reports audio = 0.
  - The live audio models (Seed Audio, ElevenLabs and others) and the CLI audio job types belong to a different API.
  - The template's definition of done says "every visible control performs its named action or is removed".
- **Alternatives considered:**
  - An Audio tab with an empty "coming soon" state, as model-catalog §3.3 proposed.
  - The same UI behind a feature flag.
  - Dropping the audio groundwork entirely.
- **Status:** Superseded by 13.21. The owner wants Audio visible.

### 4.10 Lookup-backed fields; Kling elements hidden

- **Decision:**
  - `style_id` and `preset_id` use custom pickers fed by 3.14. `custom_reference_id` and `custom_reference_strength` are hidden in v1, because Soul ID training is v2 (13.9).
  - Soul ID versions map to generators: `model_version` v1 → Soul Standard, v2 → Soul 2.0, cinema → Soul Cinema. This mapping is inferred.
  - Soul Cinema never sends `style_id`.
  - Kling `elements` stay hidden.
- **Context:** Element ids must belong to the account that owns our key, and no documented endpoint creates or lists them.
- **Alternatives considered:** A free-text element-id field, which users could never fill.
- **Status:** Decided.

### 4.11 Ads Studio and Characters are dedicated pages

- **Decision:**
  - **Ads Studio** gets a form page with brief, niche, audience, language, aspect, batch 1–8 and up to 10 product images. Its indexed `images[]` and `errors[]` land in the normal history.
  - **Characters (Soul ID)** gets a training page: upload 1–100 images, poll status, and surface `429` + `Retry-After` when too many trainings are running.
- **Context:**
  - Neither fits the prompt dock.
  - Soul ID training has its own lifecycle (3.11).
  - Ads Studio returns one request id for the whole batch.
- **Alternatives considered:** Squeezing both into the generic picker.
- **Status:** Superseded by 13.9. Ads Studio is an Image picker entry, and Soul ID training is v2.

---

## 5. Template vs docs

### 5.1 Source precedence

- **Decision:**
  - **API behaviour:** the live docs win. Then the console, then the template.
  - **UI and component patterns:** the template wins. Then the live site.
  - **Exception:** where the template has no counterpart (global site chrome, pricing, community, effects), the live site is the reference.
  - **Within the docs:** a model page beats `openapi.json`, which `llms.txt` calls "supplementary". An example is Soul Standard.
  - The CLI and the skills are used only for positioning hints.
- **Context:** Without a rule, the companion docs disagreed with each other (§10 lists the disagreements).
- **Alternatives considered:** Live-site parity everywhere. That copies controls which have no API.
- **Status:** Decided.

### 5.2 Keep the template's contracts

- **Decision:** Keep the following, extending them only in backward-compatible ways (`components/studio/AGENTS.md`: "Import these; do not fork"):
  - `generation/actions.ts` and `app/api/upload/route.ts` as server boundaries, now joined by the brief's route handlers (13.5);
  - the action names `submitGeneration`, `getGenerationStatuses` and `cancelGeneration`;
  - the `useRuns` return shape `{records, running, loaded, error, submit, cancel, remove, setError}` and the `RunRecord` type;
  - the component props.

  Optional additions are allowed. For example, `hasMore` / `loadMore` on `useRuns`, wired to `UserGenerations.onLoadMore`.

  `RunRecord.id` becomes our run id (3.3), and `requestId` is filled in once Higgsfield accepts the job.
- **Context:** `layouts/AGENTS.md` says to replace the persistence modules but "keep the `useRuns` interface".
- **Alternatives considered:** Rewrite the controller hook, which would break every consumer.
- **Status:** Decided.

### 5.3 What Phase 1 strips

- **Decision:** Delete:
  - BYOK: `key-dialog.tsx`, `generation/credentials.ts` and the credential server actions;
  - the `hf_device` cookie: `generation/device.ts` and `proxy.ts` (nothing reads it; `proxy.ts` may be reused for Auth.js);
  - the IndexedDB history (`lib/studio/kv.ts`, plus `loadHistory` / `saveHistory`);
  - dead code: `generation/plane.ts`, `generation/stores/media.ts` and `prompt.ts`.

  Replace with MongoDB-backed server actions (user-scoped, newest first, cursor pagination):
  - history;
  - projects (`hf.projects.v1`);
  - uploads (`hf.uploads.v1`).

  Their store APIs and types stay the same.
- **Context:** See template-notes §7.
- **Alternatives considered:** Keep the browser storage and sync it to the server. That makes two sources of truth.
- **Status:** Decided.

### 5.4 Per-viewer preferences stay in localStorage

- **Decision:** Keep `useActive` (`hf.active.v2`), `useSettings` (`hf.settings.v1`) and `browser-storage.ts`. Unsent drafts and promo-bar dismissal are also per-browser. Every read and write stays SSR-safe.
- **Context:** The last model and settings used are per-viewer conveniences, not records.
- **Alternatives considered:** Store them per user in MongoDB. That adds a round trip for no product gain.
- **Status:** Decided.

### 5.5 AGENTS.md rules: keep or amend

- **Decision:** Our repo carries the template's AGENTS.md files with four amendments:
  - "Preserve every installed model…": replaced by 4.3.
  - "No app header": scoped to the studio surfaces (6.1).
  - BYOK wording: removed (the httpOnly-cookie key, "using the saved platform key", the `KeyDialog` rule and the "Missing key (the key dialog opens)" verification scenario).
  - Browser-local persistence wording ("History and projects are browser-local", `lib/studio/` as IndexedDB storage): rewritten for MongoDB (5.3), keeping "keep the `useRuns` interface".

  Everything else is kept verbatim in spirit:
  - server boundaries;
  - Cancel reaches the platform;
  - never hand-edit the generated barrel;
  - uploads are PUT with every header and no credentials;
  - never unmount loaded media;
  - never filter out failed runs the user saw;
  - no SSR access to `window` or storage;
  - dark theme only;
  - every visible control works or is removed.
- **Context:** Agents and engineers read these files first, so a silent deviation would get undone.
- **Alternatives considered:** Drop the AGENTS.md files. That loses useful invariants.
- **Status:** Decided.

### 5.6 Tests follow the new contracts

- **Decision:**
  - Keep `node --test` and `tests/media-inputs.test.mjs`.
  - Rewrite `tests/credentials.test.mjs` for the environment config.
  - Update `tests/upload.test.mjs`, which asserts `Key test_api_key` on the platform client and the BYOK "Connect your Higgsfield API key" message, to the `id:secret` header and our signed-out message. It never calls the route itself, so add a route test for the session check.
  - Add mapper tests that check every shipped entry's body against `docs/higgsfield-model-schemas.json`.
- **Context:** The template's tests check media caps for every model, but its request-body (`toPlatform`) tests cover only Seedance.
- **Alternatives considered:** Rely on E2E alone. Too slow to catch schema drift.
- **Status:** Decided.

---

## 6. UI

### 6.1 Global chrome copies the live site, and StudioSidebar stays inside the workspace

- **Decision:**
  - **Desktop (≥ 768):** a sticky top nav in the live site's two measured densities: 52px on marketing pages (Explore, Pricing) and a compact 36px on app pages (generators, Effects, Community, Assets). The earlier 44–45px reading was the promo bar (ui-inventory §3.1).
  - ~~**Mobile (< 768):** a 5-slot bottom tab bar (Home, Community, centre Generate, Library, Profile), with no hamburger.~~ Superseded by 13.8: the nav collapses into a sheet (brief §9).
  - **StudioSidebar:** the template's sidebar is used only in signed-in workspace views (`/assets`, `/projects/[id]`). Its key-status row becomes an account and credits row (a backward-compatible prop).
- **Context:**
  - The template's "No app header" belongs to a single-screen studio and has no site chrome.
  - Artifix is a site-level clone of the UX, so this is the §5.1 exception.
  - `layouts/AGENTS.md` keeps "a status row", so changing its content is allowed.
- **Alternatives considered:**
  - Template only, no header: loses the site navigation.
  - Both header and sidebar on every page: two navigation systems.
- **Status:** Decided.

### 6.2 Navigation lists only what we can back

- **Decision:** The top nav lists Explore, Image, Video, Effects, Community and Pricing, plus Login and Sign up. Audio is listed too (13.21). Mega-menu "Models" columns are generated from our catalog. We keep the horizontal-scroll overflow (hidden scrollbar, 72px edge fade), but do not copy Higgsfield's 24-item strip.
- **Context:** Listing a model or feature that we cannot call breaks the "every control works" rule.
- **Alternatives considered:** Copy the live nav as-is.
- **Status:** Decided.

### 6.3 The image page: full-bleed canvas plus bottom dock

- **Decision:** `/image` is a full-bleed canvas (the user's feed, or an empty hero) with a fixed bottom `StudioPromptBox` dock and a View menu. There is no left panel and no Create/Edit tabs. References switch an entry from create to edit.
- **Context:** The live site and the template's dock agree here.
- **Alternatives considered:** The side-panel layout of the live audio page.
- **Status:** Superseded by 13.7: one left-panel generator layout, per brief §9.

### 6.4 Video page layout

- **Decision:**
  - The default is the template's single controlled dock state, shared with `/image`, with the input mode inferred from attached media.
  - Create Video, Edit Video and Motion Control are a segmented filter on the picker and slot set, not separate states.
  - Seedance 2.5's Extend Video is a sub-mode.
- **Context:** The live `/ai/video` uses a 320px left control panel. `layouts/AGENTS.md` asks for "one controlled dock state… infer input mode from media; do not fork state" (ui-inventory §7).
- **Alternatives considered:** Rebuild the live 320px panel from `PromptBox` parts, keeping the same state.
- **Status:** Superseded by 13.7: the left control panel, as the brief specifies.

### 6.5 Settings pills are inline and schema-driven

- **Decision:**
  - Extend `StudioPromptBox` with an optional `maxInlineSettings` prop (default 1, as today). Our layouts pass 3–5, matching the live dock.
  - A pill renders only if the active workflow's schema has that field, with options taken from the schema's enum, never from Higgsfield's UI.
  - The remaining settings stay behind "All settings" (`SettingsDialog`).
- **Context:** The template hard-codes `MAX_INLINE_SETTINGS = 1`. The live dock shows 3–5 pills inline.
- **Alternatives considered:**
  - Fork the component, which AGENTS.md forbids.
  - Accept a single inline pill, which hurts parity.
- **Status:** Decided.

### 6.6 One responsive app with a working mobile composer

- **Decision:**
  - No user-agent-sniffed pages and no second app shell.
  - Below 768px the generator panel stacks above the feed, and Generate becomes a bottom sticky bar that respects safe areas (brief §9, 13.7). There is no bottom tab bar (13.8).
  - Phones get working generation, never a "coming soon" gate.
- **Context:** Higgsfield hides image and video generation below 768px. The template forbids a second shell.
- **Alternatives considered:** Desktop-only generation, as on the live site.
- **Status:** Decided.

### 6.7 Auth UI: magic links only

- **Decision:**
  - **Shell:** clone the live auth modal (two panes at xl with a media carousel, 560px at md, full screen below 768).
  - **Content:** only an email field and a Continue button that stays disabled until the email is valid. There are no OAuth or SSO buttons.
  - **Verify-request:** an Auth.js "check your email" state appears in the same column.
  - **Full page:** `/login`, for deep links, the Profile tab and the Auth.js sign-in page.
  - **First sign-in:** requires a Terms/Privacy/age consent checkbox.
  - **Gating:** Generate and Upload open the modal before any server call. The draft prompt and settings survive sign-in.
- **Context:** The live modal offers Google, Apple, Microsoft and SSO, which we do not support, so showing dead buttons is not an option.
- **Alternatives considered:**
  - Add Google through Auth.js later: optional.
  - Show the live site's fake "In progress" tile followed by a gate: deceptive, and it invites accidental API calls.
- **Status:** Decided. The minimum age is an owner question (8.9).

### 6.8 Signed-in header and `/account`

- **Decision:** An original design in the live pill style (36px, r10, white/5): a credits pill plus an avatar menu with Account, Billing (Stripe Customer Portal) and Sign out. `/account` holds credits, plan, top-ups and sign-out, and it is also the mobile Profile target.
- **Context:** The signed-in header cannot be observed while signed out, and the template has no header.
- **Alternatives considered:** Keep account controls only in the sidebar row. Not visible on marketing pages.
- **Status:** Decided.

### 6.9 History, tiles and lightbox

- **Decision:**
  - **Own history:**
    - `UserGenerations` (justified rows, 6px gap, density slider) stays the only feed for the user's own history.
    - Add Filter (model, date range, Hide failed, Liked, Downloaded) and View (layout, split by date, card size) as backward-compatible extensions. Hide failed is **off** by default, keeping the template rule that failed runs stay visible.
  - **Tiles:**
    - `GenerationTile` renders every state.
    - An `nsfw` run reads "Blocked by the content filter", and a canceled run reads "Canceled".
  - **Lightbox:** `GenerationDetailModal` is the lightbox.
  - **Public feeds:** Community and Effects use a separate masonry component (no template counterpart).
- **Context:** The template's invariants (template-notes §9) and the live History controls (ui-inventory §4.9).
- **Alternatives considered:** A masonry layout for the user's own history. That breaks the template's only-feed rule.
- **Status:** Decided.

### 6.10 Batch and concurrency UX

- **Decision:**
  - **Batch control:** shown only where the schema has a batch field: Soul `batch_size` as a 1↔4 toggle, and Ads Studio's 1–8 stepper on its own page. Other models get no batch control in v1, so there are no hidden N-parallel submissions.
  - **In flight:** the template behaviour stays: one batch in flight per browser tab, with Generate becoming Cancel. The server-side per-user cap (3.15) covers multiple tabs and devices.
  - **Cost:** shown on Generate (`cost`, with optional struck `oldCost`) and hidden while Generate is disabled.
- **Context:** The live site shows a "1/4" stepper even on models whose schema has no batch field. The template allows only one batch in flight per browser, and `layouts/AGENTS.md` requires the Generate→Cancel CTA.
- **Alternatives considered:** N parallel submissions behind a 1–4 stepper. Each would be billed separately and add queue pressure.
- **Status:** Decided. This can be revisited after launch.

### 6.11 Controls with no documented parameter are not built

- **Decision:** Do not build:
  - Seedance Extend "Direction" (Sequel/Prequel);
  - Draw / inpaint;
  - Color Transfer;
  - Higgsfield's named preset cards;
  - "Split view" download;
  - Try in ChatGPT;
  - Move to, Create element, Assign to element, Translate, Change voice, Relight and similar items in the lightbox menu.

  Do not copy Higgsfield's observed bugs:
  - Filter/View overflow at 390px;
  - the academy strip clipped behind the tab bar;
  - a wrong `aria-label`;
  - the scroll-lock gutter shift;
  - a close button that relies on `history.back()`.
- **Context:** ui-inventory §4 and the "every visible control works" rule.
- **Alternatives considered:** Placeholder controls. They are inert, which is forbidden.
- **Status:** Decided.

### 6.12 Visual tokens

- **Decision:**
  - **Tokens:** Quanta tokens as the template resolves them: `--background` `#131416`, text `#ffffff`, secondary `#828282`, the 112×80 Generate CTA, Inter, Space Grotesk and the template's IBM Plex Mono (not Space Mono).
  - **New tokens** with no Quanta counterpart, for global-chrome pages:
    - `--page-bg` `#0F1113` (the live site switches to `#131517` below 768px on the Explore page `/` only; its app pages keep `#0F1113`, ui-inventory §2.1);
    - panel `#131517`;
    - dock inner `#27292C`;
    - lime bevel `#829B19`;
    - the `rgba(217,217,217,.04)` hairline;
    - lime tints at 8%, 14% and 24%.
  - **Focus:** a visible 2px lime focus ring (`--ring`) with an offset everywhere.
  - **Lime:** reserved for Generate, active states and one primary CTA per marketing screen (such as Sign up).
  - **Motion:** honour `prefers-reduced-motion`.
- **Context:** The live values differ slightly (`#F7F7F8` text, a 120×80 CTA). The template wins for component styling (5.1). The live site's focus ring is invisible, which is an accessibility gap.
- **Alternatives considered:** Pixel-match the live values everywhere. That forks the token set.
- **Status:** Decided. The accent itself is 2.3.

### 6.13 Cookie consent and promo surfaces

- **Decision:**
  - **Cookie card:** our own card with Reject first and the same visual weight as Accept, plus Preferences. Non-essential cookies are off by default, the card loads before any analytics, it never covers the primary CTA, and the footer's "Cookie Settings" reopens it.
  - **Promo bar:** the optional `header-promotion` row, which collapses with `grid-template-rows` 1fr→0fr. It appears only on generator pages, only when signed out, and only during an active Stripe promotion. It has a close button on mobile too, and the dismissal is remembered per browser.
  - **Pricing-pill sticker:** driven by the active promotion. It is hidden when there is none and never hard-coded.
- **Context:** The live site uses a third-party consent manager that can appear late and cover the Generate button. Its discount sticker shows different numbers on desktop and mobile.
- **Alternatives considered:** A third-party consent manager, which is heavier. No banner, which is not compliant if analytics ship.
- **Status:** Decided. Whether any analytics ship is owner input (8.9).

### 6.14 Effects and Community are our own data

- **Decision:**
  - **Effects:** an `effects` collection in MongoDB. Each effect has a slug, title, R2 preview media, input-slot definitions mapped to the backing model's documented roles, a backing documented REST path, a prompt template and default settings. Generate calls only that documented endpoint with schema-valid parameters.
  - **Community:** only generations their owners explicitly publish. `nsfw`, failed and canceled runs can never be published. Likes and favourites are our own collections, and every item has a Report action.
  - **Routes:**
    - `/effects/[slug]` merges Higgsfield's two effect routes;
    - `/community` uses cursor pagination with a page size of 24;
    - `/g/[id]` is the share page, also opened as an intercepted modal.
- **Context:** No effect, community or feed endpoint exists in the docs. The Genjutsu and Marketing Studio preset lists are model inputs, not effects.
- **Alternatives considered:** Sending Higgsfield effect slugs or recreate ids, which are undocumented.
- **Status:** Decided for the data model. Scope is 6.17.

### 6.15 Launch media

- **Decision:** All launch media is our own. That covers the Explore hero carousel, banners, tool cards, effect previews, empty states and `HeroComposition` images. It can be produced with our own key from Live models, at real cost.
- **Context:** Higgsfield media cannot be reused (2.5), and the template's placeholders must be replaced.
- **Alternatives considered:** Stock media, which looks generic and has licensing of its own.
- **Status:** Decided by 13.16. We generate the media in Phase 7 and bring the shot list and its cost to that checkpoint.

### 6.16 Route map

- **Decision:** These routes, following ui-inventory §7:

  | Route | Purpose |
  |---|---|
  | `/` | Explore |
  | `/image` | Image generator |
  | `/video` | Video generator |
  | `/effects` | Effects gallery |
  | `/effects/[slug]` | One effect |
  | `/community` | Community feed |
  | `/g/[id]` | Share page and lightbox |
  | `/assets` | Asset library |
  | `/projects/[id]` | Project view |
  | `/pricing` | Plans |
  | `/account` | Account, credits and billing |
  | `/login` | Sign-in |
  | `/admin` | Admin (role `admin`, brief §9) |
  | `/legal/*` | Terms, Privacy and Acceptable use |

  `/library` and `/history` redirect to `/assets`. `/audio` is routed (13.21). 13.9 dropped `/ads-studio` and `/characters`.
- **Context:** Higgsfield returns 404 on `/history`, and its `/library` goes elsewhere.
- **Alternatives considered:** The live route names (`/ai/image`, `/asset/all`). They are not ours to mirror.
- **Status:** Decided.

### 6.17 v1 scope for Community and Effects

- **Decision:** The default is to build both, as specified in 6.14 and ui-inventory, if the plan keeps them in v1:
  - Community needs a moderation owner and a process for Report.
  - Effects needs authored presets plus preview media (6.15).
- **Context:** Neither feature has API backing, so both are pure product work with ongoing operating cost.
- **Alternatives considered:** Ship generators first and add Community and Effects later. In that case the Community tab is hidden.
- **Status:** Decided by 13.9: both are in v1, as the brief specifies.

---

## 7. Billing & pricing

### 7.1 Credits charged per job

- **Decision:** `credits = ceil(estimate_usd × CREDIT_MARKUP ÷ CREDIT_USD_VALUE)`.
  - `estimate_usd` comes from `POST /estimate/{path}` with the exact submit body (the string `usd`, parsed as a decimal).
  - With the defaults (1.5 and 0.01), the docs' illustrative Ads Studio price of ≈ $0.084 per image becomes `ceil(12.6)` = 13 credits.
  - Rounding and minimum charge follow this formula until the owner sets them.
- **Context:** The docs say the estimate for the authenticated account is authoritative. Prices depend on the model and its parameters. Some models, Ads Studio among them, reconcile the charge on completion.
- **Alternatives considered:** Charge from a static price table only. It drifts from what Higgsfield actually charges us.
- **Status:** Superseded by 13.13: the brief's pure `priceFor` function prices from the price table, and `/estimate` acts as a guard. The markup and the value of a credit are confirmed at the Phase 5 checkpoint.

### 7.2 Credit ledger: reserve, capture, release

- **Decision:** An append-only credit ledger in MongoDB:
  - **Reserve** at submit, in a transaction with the generation document.
  - **Capture** on `completed`.
  - **Release** on `failed`, `nsfw` and `canceled`, on any rejection before Higgsfield accepts the job, and on `429`.

  Transactions need a replica set, so local development uses a single-node replica set or Atlas.
- **Context:** Higgsfield does not charge for failed, nsfw, canceled-while-queued, `429` queue-full or idempotent-replay requests, so neither do we.
- **Alternatives considered:**
  - A mutable balance field: no audit trail, and it races.
  - Charging on completion only: users could overspend their balance.
- **Status:** Decided.

### 7.3 Display prices wait for the owner's account price list

- **Decision:**
  - Picker "from" prices, the pricing page and the Generate-button cost come from a `model_pricing` table seeded from the **owner's account** price list.
  - `price.ts` and that seed are blocked on the price list (Phase 5).
  - Until then, the Generate-button cost shows "—" in development.
  - The signed-out console snapshot (model-catalog §7.3: an undocumented `dash.higgsfield.ai` route, 89 modes, 2026-10-24) is reference-only, for markup planning and sanity checks. It is never shown to users or used for charging.
  - We will not sign in to the Console on the owner's behalf. The owner provides either:
    - an export or screenshot of the price list (for example, the signed-in `/api/v2/pricing/models/?page=1&page_size=50` response, or a CSV of endpointId, unit, resolution, duration or batch, and USD);
    - or signs in themselves in the in-app browser so that we can read it.
- **Context:**
  - Account prices can differ from the public sale prices (the console FAQ mentions sign-up discounts and "pick 3 models" discounts).
  - The Console requires the owner's login.
- **Alternatives considered:** Display the public snapshot with a label, as model-catalog §7.4 proposed. It risks showing prices we do not charge.
- **Status:** Superseded by 13.13. The console price list is public, so it seeds `model_pricing` now.

### 7.4 Submit-time price check

- **Decision:**
  - When estimate-based credits exceed the displayed cost, the server returns the new cost and the user must confirm again.
  - When they are lower, we charge the lower amount.
  - When the estimate call fails, we fall back to the `model_pricing` price. If neither exists, we block the submit with a retryable "pricing unavailable" error, rather than guessing.
- **Context:** The estimate endpoint's error codes, rate limits and model coverage are not documented.
- **Alternatives considered:** Always charge the displayed price, which risks under-charging. Silently charge the estimate, which surprises users.
- **Status:** Superseded by 13.13. The server refuses with `PRICE_CHANGED` instead of asking the user to confirm again, and never charges above the price shown.

### 7.5 Higgsfield account balance is an operational dependency

- **Decision:**
  - A `403` for insufficient balance means the platform is down for everyone. Page the operator, release the user's reservation, and show a neutral "temporarily unavailable" message.
  - The owner funds the Higgsfield balance and sets an alert threshold.
  - Funds expire one year after they are added, so top-ups should track expected spend.
- **Context:**
  - Billing is pay-as-you-go from the account balance; invoicing is available for committed-use or enterprise contracts.
  - The organizations permission matrix lists "automatic payments" as an admin-only billing setting (enterprise/organizations), but the docs do not describe how they work. The owner should check in Console whether an automatic top-up exists before we rely on alerts alone.
- **Alternatives considered:** Enterprise invoicing. Owner choice.
- **Status:** Owner action before launch (13.17, §12).

### 7.6 No "unlimited" offers

- **Decision:** We do not copy the site's "unlimited" plans or promotions (for example "Kling 3.0 Unlimited"). Every plan grants a finite number of credits.
- **Context:** Every API call costs us real money.
- **Alternatives considered:** Fair-use "unlimited". Still unbounded cost.
- **Status:** Decided.

### 7.7 Plan structure on Stripe

- **Decision:**
  - **Page layout** cloned from the live site, with our own numbers:
    - Individual and Business tabs;
    - a Monthly/Annual switch, defaulting to annual, whose savings badge appears in the Monthly state;
    - three individual cards plus a teams teaser;
    - per-card credit-tier sliders;
    - a comparison table and an FAQ.
  - **Mobile:** a single responsive page. Cards stack below 640px, and the full comparison opens in a bottom sheet.
  - **Stripe Price IDs** are keyed by plan, credit tier and interval. Business plans also price per seat.
- **Context:** ui-inventory §4.7. The numbers are the owner's.
- **Alternatives considered:** A single top-up-only model. Simpler, but no parity.
- **Status:** Superseded by 13.14: Free, Starter, Plus and Ultra per brief §8, with no seats. The numbers come at the Phase 5 checkpoint.

### 7.8 Top-ups

- **Decision:** Credit packs are sold through one-time Stripe Checkout in the signed-in billing area (`/account`, or a modal), linked from the pricing FAQ. There is no public grid of top-up packs.
- **Context:** The live pricing page has no visible credit-pack section; its FAQ only mentions packs.
- **Alternatives considered:** A public grid of packs, which would need a product decision we do not have.
- **Status:** Superseded by 13.14: a top-up section on `/pricing`, as the brief specifies.

### 7.9 Reconciliation

- **Decision:** Reconcile monthly against Higgsfield invoices and billing records, comparing them with our ledger. `GET /models/usage` is used for analytics only.
- **Context:** The docs say `/models/usage` "is not a billing record": it can lag and counts only completed generations.
- **Alternatives considered:** Reconcile against `/models/usage`. Incomplete.
- **Status:** Decided.

### 7.10 User credit expiry and refunds

- **Decision:**
  - The default is that subscription credits and top-up credits follow the owner's policy, which is not yet set.
  - Jobs that fail, are blocked by moderation or are canceled are always released automatically (7.2).
  - Cash refunds are handled through the Stripe portal policy.
- **Context:** Higgsfield's balance expires one year after it is added. Our policy can differ, but should not promise more than that.
- **Alternatives considered:** Credits that never expire, which is a liability.
- **Status:** Superseded by 13.15 (the brief's bucket rules).

---

## 8. Security

### 8.1 Credentials stay on the server

- **Decision:**
  - The Higgsfield key, webhook secret, Stripe and R2 secrets are read only on the server.
  - No `NEXT_PUBLIC_` variable ever holds a secret.
  - The browser never talks to Higgsfield.
  - The header-injection guard from 3.2 is kept.
  - Secrets are never pasted into chat, commits or logs.
- **Context:** The docs forbid browser or mobile calls. A single shared key makes any leak account-wide.
- **Alternatives considered:** None.
- **Status:** Decided.

### 8.2 Authentication and ownership on every server action and route

- **Decision:** `submitGeneration`, `getGenerationStatuses`, `cancelGeneration`, the upload route, list and remove actions, and the lookup proxies all:
  1. call `auth()`;
  2. check that the run, upload or project belongs to the user in MongoDB;
  3. then check credits.

  The upload route keeps the template's cross-origin `Origin` rejection.
- **Context:** With BYOK, the template's missing checks were tolerable. With one server key, any user could poll or cancel any `request_id` (an IDOR).
- **Alternatives considered:** Client-side checks. Not security.
- **Status:** Decided.

### 8.3 Only media URLs we issued reach the API

- **Decision:** The server accepts only these as model inputs:
  - URLs of R2 objects owned by the requesting user;
  - our own stored outputs.

  It rejects any other URL, including arbitrary `http(s)` links.
- **Context:**
  - The template's `validateMedia` accepts any `^https?://`.
  - With our key, that would make Higgsfield fetch arbitrary URLs at our expense and under our account.
  - The docs require public HTTPS inputs.
- **Alternatives considered:** A URL denylist. It is bypassable.
- **Status:** Decided.

### 8.4 Logging policy

- **Decision:**
  - **Logged:** `request_id`, `X-Correlation-ID`, the model path, the status code and timings.
  - **Never logged:** credentials, the webhook secret, presigned URLs, prompts or media URLs.
  - The template's body logging in `generation/platform.ts` is removed.
- **Context:** Support asks for `request_id` together with `X-Correlation-ID`. Prompts are user content.
- **Alternatives considered:** Logging redacted bodies. Easy to get wrong.
- **Status:** Decided.

### 8.5 Verify webhooks

- **Decision:**
  - Higgsfield webhooks are verified as in 3.7.
  - Stripe webhooks are verified with Stripe's signature check on the raw body.
  - Both handlers are idempotent on the event id.
  - Ledger writes happen only from verified events or from our own server flows.
- **Context:** Both webhook sources move money or credits.
- **Alternatives considered:** None.
- **Status:** Decided.

### 8.6 Limit the shared key's blast radius

- **Decision:** These controls stop one user from exhausting shared capacity or our balance:
  - the global semaphore and per-user caps (3.15);
  - a per-user submit rate limit;
  - reservations that cannot exceed the user's balance;
  - an operator alert on unusual spend.

  Auth.js magic-link requests are rate-limited per email address and per IP.
- **Context:** Our policy. The docs document no per-user limits, because Higgsfield sees only our account.
- **Alternatives considered:** Rely on Higgsfield's account queue alone.
- **Status:** Decided.

### 8.7 Signed-out users never reach Higgsfield

- **Decision:** No Higgsfield call, estimate call or upload happens without a session. Generate and Upload open the auth modal first (6.7).
- **Context:** The live site runs fake generations for signed-out users. We pay for every call made with our key.
- **Alternatives considered:** Anonymous trial generations. They are costly and open to abuse.
- **Status:** Decided.

### 8.8 Data deletion and training opt-out

- **Decision:**
  - When a user deletes a generation, we delete its R2 objects and call `DELETE /requests/{id}`.
  - Account deletion does the same for every run.
  - The Console's model-training opt-out is turned on, because these are our users' outputs.
- **Context:**
  - The training opt-out is off by default and set per account (enterprise/model-training).
  - `DELETE` removes outputs, inputs, prompt and webhook URL, but keeps billing records.
- **Alternatives considered:** Let the outputs expire naturally after 7 days. But Higgsfield keeps the request records, and the training setting is separate.
- **Status:** Owner action before launch (13.17, §12).

### 8.9 Legal and user-generated content policy

- **Decision:** Ship the following:
  - Terms, Privacy and Cookie pages;
  - a consent checkbox at first sign-in;
  - a Report action on community items;
  - no publishing of `nsfw` runs.

  The default minimum age follows the live site (18+) until legal confirms. No analytics are loaded unless the owner names a provider; consent gates it either way.
- **Context:** The live site's sign-up variant requires a Terms/Privacy/18+ checkbox. Moderation policy varies by model.
- **Alternatives considered:** Launch without legal pages. Not acceptable.
- **Status:** Superseded by 13.18: placeholder pages now, the texts at Phase 7.

---

## 9. Process

### 9.1 Keeping this log

- **Decision:**
  - Every phase appends its decisions here.
  - A reversal is a new entry that supersedes the old one.
  - Companion docs are corrected or annotated when this log overrides them (§11).
  - When the owner answers, the entry and the §12 checklist are both updated.
- **Context:** Several research streams produced overlapping decisions. This file is where they are reconciled.
- **Alternatives considered:** Keep decisions scattered in each doc.
- **Status:** Decided.

### 9.2 We never sign in to owner accounts

- **Decision:** We do not sign in to the Higgsfield Console, Stripe, Resend, Cloudflare or MongoDB on the owner's behalf. We also do not enter credentials anywhere. The owner either exports the data or signs in themselves, for example in the in-app browser.
- **Context:** Owner-only access, and our own safety rules.
- **Alternatives considered:** None.
- **Status:** Decided.

### 9.3 Regenerate the schemas when the docs change

- **Decision:**
  - Move the extractor (`%TEMP%\artifix-pw\extract-schemas.mjs`) into the repo's `scripts/` in Phase 4.
  - Re-run it against a fresh docs mirror before Phase 4 starts, before launch, and whenever docs.higgsfield.ai changes.
  - Diff the output and record new or changed workflows here.
- **Context:** The schemas file is the catalog's ground truth (1.4), and its extractor currently lives in a temporary folder.
- **Alternatives considered:** Hand-edit the JSON. That loses traceability.
- **Status:** Decided.

### 9.4 Capture and browsing conduct

- **Decision:** All research of the live site and the Console follows these rules:
  - read-only;
  - cookies declined;
  - never type into forms or submit them;
  - never click Generate, Like or comment;
  - never send credentials;
  - never call `api.higgsfield.ai` without our own key.

  The internal `dash.higgsfield.ai` routes are read for research only, and the app never calls them.
- **Context:** This is what Phase 0 followed (1.6), and later phases follow the same rules.
- **Alternatives considered:** None.
- **Status:** Decided.

### 9.5 Watch list to re-check before launch

- **Decision:** Before launch, re-check:
  - the template license (2.4);
  - new docs pages for Kling 4.0, Genjutsu Lite, AI Influencer, Soul 2.0 image-to-image and any audio model (4.4, 4.9);
  - documentation of the Template-only paths (4.3);
  - documentation of the webhook retry schedule and the idempotency-key TTL;
  - the two header heights (6.1), in case the live site changes them;
  - the exact blue accent values, if they are used.
- **Context:** All of these change what we can ship.
- **Alternatives considered:** None.
- **Status:** Decided.

### 9.6 Quality gates

- **Decision:**
  - Every phase must pass `pnpm typecheck`, `pnpm build` (with strict TypeScript, not weakened) and `node --test`.
  - Phase 8 adds Playwright E2E tests against the Stripe test mode and the Higgsfield dev key.
  - A mapper test validates every shipped entry against the schemas (5.6).
- **Context:** These are the template's definition of done plus our own catalog check.
- **Alternatives considered:** None.
- **Status:** Decided.

### 9.7 Questions to relay to Higgsfield support

- **Decision:** The owner relays these documentation gaps, which affect launch hardening, to Higgsfield support or Discord:
  - the `Idempotency-Key` TTL, and what happens with concurrent duplicates;
  - the webhook retry schedule;
  - upload size limits and the CORS policy of `upload_url`;
  - the estimate endpoint's model coverage and rate limits;
  - the per-model server timeouts;
  - the shapes of the extra artifacts;
  - whether undeclared fields are ignored on schemas without `additionalProperties:false`;
  - an API for Kling elements;
  - a roadmap for audio endpoints;
  - whether Marketing Studio Image 2.5 equals "GPT Image 2.5".

  The full lists are higgsfield-api.md §22 and model-catalog.md §8.
- **Context:** None of these block development. Each is guarded by a conservative default.
- **Alternatives considered:** None.
- **Status:** Optional owner action (13.17). Each gap has a conservative default.

---

## 10. Template ↔ docs disagreements

The rule (5.1): **live docs win for API behaviour, and the template wins for UI and component patterns.** The live site is the reference only where the template has no counterpart.

### 10.1 API behaviour (docs win)

| Topic | Template | Docs | We follow | Why |
|---|---|---|---|---|
| Auth header | `Authorization: Key <one pasted key>` (`credentials.ts`) | `Key <key-id>:<key-secret>` (authentication, headers, openapi) | Docs | Documented format; our env holds an id and a secret |
| Key source | Dialog links to open.higgsfield.ai/api-keys | console.higgsfield.ai | Docs (console 301-redirects to open, so it is the same console) | The dialog is deleted anyway |
| Undocumented model paths | 5 entries (10 paths) visible: `higgsfield-ai/dop/lite`, `flux-2-pro`, `blackforestlabs/flux-3/*`, `bytedance/seedance-2.0/fast/*` and `/mini/*`. AGENTS.md says to keep unverified models visible | No docs page | Docs: an allowlist that is off by default (4.3) | Never invent an endpoint |
| Generic defaults | `imageModel()`: aspect includes "auto", resolution 1k/2k/4k, reference:8. `videoModel()`: 16:9/9:16/1:1, 720p/1080p, duration 4–10 (default 5) | Per-workflow schemas, for example: MiniMax H3 resolution only "2K"; Hailuo duration 6/10; LTX 6/8/10; Wan 2.6 5/10/15; Kling 2.5 Turbo, 2.6 and Omni first-last-frame 5/10; Recraft V4.1 resolution only "1k" | Docs (4.1) | The API rejects or ignores the template's values |
| Undeclared fields | `mapByPaths` always sends aspect_ratio, resolution and duration, plus `image_urls` with refs | `additionalProperties:false` on Ideogram, Recraft, Qwen, Z-Image, MiniMax H3, LTX, PixVerse and others; most image-to-video endpoints have no aspect_ratio | Docs: per-family mappers that send declared fields only | Strict schemas reject the request |
| End-frame field | `mapByPaths` sends `last_image_url` on every `image` path and `last_frame_url` on `firstLast` paths; only `mapSeedance` sends `end_image_url` | `end_image_url` (Seedance, Wan 2.7/3.0, H3, LTX, PixVerse); `last_frame_url` (Kling O3/Omni); `last_image_url` (Kling 3.0) | Docs, per family | Wrong field names are dropped or rejected |
| Required media | kling-2.5, kling-o1 and kling-3-motion do not require their media | The endpoints require `image_url`, `first_frame_url`, or `image_url` + `video_url` | Docs: `requiredRoles` | A text-only submit is rejected |
| Prompt requirement | `requirePrompt` is set only on Seedance 2.5 Edit/Extend; `canGenerate` lets a media-only request send `prompt: ""` elsewhere | Prompt required on most workflows (minLength 1 or 2, or `\S`); Kling 3.0 usage notes require it | Docs, enforced in the UI and on the server | Avoids rejected submits |
| Image path derivation | `t2v()` derives an image path only for paths ending in `/text-to-video`, so LTX image-to-video is never used | `lightricks/ltx-2.5/image-to-video/{fast,pro}` | Docs: explicit paths | Start frames are silently dropped otherwise |
| Coverage | 38 entries reach 51 of the 84 workflows | 84 workflows | Docs: add the missing 33 | Completeness |
| Seedance 2.5 resolution | No 1080p | 480p / 720p / 1080p | Docs | Documented option |
| Status output | `mapStatus` keeps only `images[].url`, `video.url` and `error` | Also `audio`, `audios`, `expires_at`, `images[].index`, `errors[]`, and zip/mov/jsx/fbx/ply | Docs: lenient parser (3.11) | Batch slots and audio would be lost |
| Submit receipt | `mapQueued` requires `request_id` and ignores `expires_after` | Soul ID training returns a character object with no `request_id`; receipts may include `expires_after` | Docs (3.11) | Soul ID would throw a 502 |
| Polling | Fixed 4 s, a 10/15-minute deadline that fails the run, no webhooks | 2 s ×1.5 up to 10 s with jitter; webhooks in production; stop on 401/404 | Docs (3.5) | Documented guidance |
| Idempotency | No `Idempotency-Key` | Send it on every submit; reuse it on retries | Docs (3.3) | Prevents duplicate billed jobs |
| Price | Never calls the estimate endpoint | `POST /estimate/{path}` → `{"usd"}` is authoritative per account | The brief's price table, with `/estimate` as a guard at submit time (13.13) | A pure, testable price on the button and no silent undercharge |
| Error bodies | Reads `detail` only as a string, so a 422 shows "Platform request failed (422)" | `detail` can be a string, a list or an object; 403 carries a top-level `code` | Docs (3.12) | Readable errors, correct alerts |
| 401 / 403 / 429 | Upload route maps 401/403 to "rejected your API key" and 429 to "rate limit" | 403 = insufficient balance or `api_key_expired` / `api_key_disabled`; 429 `account_queue_full` → wait `Retry-After`, resend with the same key | Docs (3.4, 3.12) | Server key semantics |
| Cancel body | POSTs `{}` with a JSON content type | The curl example sends no body; `202` with an empty body | Docs | Match the documented call |
| Uploads as a library | Higgsfield presigned uploads are persisted as the asset library (`useUploads`) | The URL expires in 1 h, is tagged `retention=temporary`, and the files are deleted within 7 days | Docs behaviour, so the library lives in R2 (3.10) | The library would vanish |
| Output retention | Higgsfield URLs are kept in IndexedDB indefinitely | Files are deleted at `expires_at` (7 days after finishing) | Docs: copy to R2 (3.9) | Durable history |
| Input URLs | `validateMedia` accepts any `http(s)` URL | Public HTTPS URLs | Docs, plus our stricter rule: only URLs we issued (8.3) | Abuse and SSRF on our key |
| Logging | Logs request bodies (prompts, media URLs) and response bodies | Never put credentials in logs; correlate by `request_id` and `X-Correlation-ID` | Docs plus our policy (8.4) | Privacy |
| Tests | Assert `Key test_api_key` and the cookie codec | `id:secret` | Docs: rewrite the tests (5.6) | Tests must follow the contract |

### 10.2 UI patterns (template wins)

For these rows, the "Docs" column holds the live site (ui-inventory), because docs.higgsfield.ai gives no UI guidance.

| Topic | Template | Docs (live site) | We follow | Why |
|---|---|---|---|---|
| App chrome | "No app header"; left `StudioSidebar` | Sticky top nav (52px marketing, 36px compact app header); 5-tab mobile bottom bar | Live site's top nav, with the mobile nav as a sheet per the brief (13.8); the template sidebar inside workspace views (6.1) | The template has no site chrome (the §5.1 exception) |
| Inline settings | `MAX_INLINE_SETTINGS = 1` | 3–5 inline pills | Template component, extended with an optional prop (6.5) | AGENTS.md: extend, do not fork |
| Generator layout | One controlled bottom dock; mode inferred from media | 320px left control panel on `/ai/video` (a bottom dock on `/ai/image`) | The brief: a left panel on every generator, built from template parts with one controlled state (13.7) | The brief specifies it |
| Mobile generation | The dock stacks below 640px; no second shell | Generators hidden below 768px, with a "coming soon" gate | The brief: the panel stacks above the feed, with a sticky bottom Generate (6.6, 13.7) | A working product on phones |
| Batch | One batch in flight; Generate becomes Cancel | A "1/4" stepper on most image models | Template, plus a batch control only where the schema has a batch field (6.10) | Template contract and API truth |
| Feed | `UserGenerations` is the only feed; failed runs are never filtered out | Square/Masonry/List views; a Hide failed filter | Template feed, extended with filters (Hide failed off by default); a separate public masonry (6.9) | Template invariants |
| Tokens | bg `#131416`, text `#fff` / `#828282`, CTA 112×80, IBM Plex Mono | `#0F1113` page, `#F7F7F8` / `#898A8B` text, CTA 120×80, Space Mono for initials | Template tokens, plus a new `--page-bg` for chrome pages (6.12) | Template wins for component styling |
| Focus | Lime `--ring` | The browser's default outline, invisible on the dark background | Template | Accessibility |
| Lime usage | `bg-primary` reserved for Generate and active states | Lime also on Sign up and marketing CTAs | Template in the studio; one lime primary CTA per marketing screen (6.12) | Keeps the CTA hierarchy |
| Model picker | One `PillSelect` in the dock | The dock picker plus a canvas preset picker ("Change") | Template; no preset picker unless we ship our own presets | Avoids two selection surfaces |

---

## 11. Where this log overrides companion docs

| Doc and section | What it says | This log decides |
|---|---|---|
| model-catalog.md §3.3, §4.1 (Surfaces), §6.4 (Audio row) | The Audio tab stays in navigation with an empty state | Audio is visible, but there is no fake Generate until a verified audio model exists (13.21, which replaces 4.9) |
| model-catalog.md §7.4 | (rewritten on 2026-10-25 to match) | Public console prices seed `model_pricing`, and `/estimate` guards submits (13.13) |
| model-catalog.md §1.1, §4.2–4.3, §6.2 (U17, U18, U27, U28), §6.4 | Ads Studio and Soul ID get dedicated pages; the console ids are Unverified | Ads Studio goes in the Image picker and Soul ID moves to v2 (13.9). The console ids are Console-documented (13.10). model-catalog carries a lead-review note |
| model-catalog.md §4.1 rule 11; higgsfield-api.md §20.7 | Uploads go through Higgsfield's presign; R2 only for other types | R2 is the store for every user upload; Higgsfield's presign is a server-side fallback (3.10). higgsfield-api.md §20.7 is annotated to match |
| higgsfield-api.md §20 items 1 and 3 (`APP_PUBLIC_URL`) | `APP_PUBLIC_URL` builds webhook URLs | Renamed to the brief's `HF_WEBHOOK_BASE_URL` (13.3). Empty means reconcile-only |
| higgsfield-api.md §22 Q15 | Key host unclear (open. vs console.) | Resolved: console.higgsfield.ai 301-redirects to open.higgsfield.ai (3.2). The `id:secret` format is confirmed when the owner creates the key |
| template-notes.md §12 | "Idempotency-Key = run id"; pin "pnpm@<exact 10.x>" | Compatible: the run id is the UUIDv4 idempotency key (3.3); we pick the exact pnpm version ourselves (1.2) |
| Lead brief (tooling) | Use the pnpm version the template pins | The template pins none (1.2) |
| ui-inventory.md §7 (`/image`, `/video`) | The layout decision is open | A left control panel on every generator (13.7), and the mobile nav as a sheet (13.8) |

---

## 12. Needs owner input

This section was rewritten by the lead review (§13). It keeps only what the brief reserves for the owner: brand assets, final prices, legal copy, accounts and credentials, plus one scope confirmation. The defaults in parentheses are what we build until the owner answers.

**Now (before Phase 1)**

- [x] **1.1** Answered 2026-10-25: the owner left it to us. The project moves to `C:\Users\josia\Documents\Artifix`, and `core.longpaths` is set globally (13.20).
- [x] **2.3** Answered 2026-10-25: **cerulean**, `--primary` `#1DACD6` (13.20). The logo stays a placeholder wordmark until the owner sends assets.
- [x] **2.2** Answered 2026-10-25: the owner left it to us. `EMAIL_FROM = Artifix <login@artifix.ai>`, so artifix.ai must be verified in Resend (13.20).
- [x] **4.9** Answered 2026-10-25: **Audio stays visible** (13.21).

**Credentials, phase by phase.** Put them in `.env.local`, never in chat.

- [ ] **Phase 2:** `AUTH_RESEND_KEY` and a verified sender domain; `MONGODB_URI` for MongoDB Atlas.
- [ ] **Phase 3:** `HF_CREDENTIALS` (a dev key from the console); the R2 bucket, its keys and `R2_PUBLIC_BASE_URL`. A tunnel for webhooks is optional, because the reconciler covers local development. While you are signed in to the console to create the key, check whether its model list shows any **Audio** models for your account (13.21).
- [ ] **Phase 5:** Stripe test keys and the webhook secret. We create the test-mode prices once the plan numbers exist.

**At the Phase 5 checkpoint: final prices (brief §8)**

- [ ] Prices for Starter, Plus and Ultra (monthly and annual), credits and concurrency per plan, top-up pack sizes and prices, the sign-up bonus, and confirmation of `CREDIT_MARKUP` 1.5 and $0.01 per credit.

**At Phase 7: legal copy**

- [ ] The Terms, Privacy and Acceptable use texts, the company name and address for the footer, and an analytics provider if you want one.

**Before launch: owner actions in owner accounts (13.17)**

- [ ] Create the production Higgsfield key.
- [ ] Reveal the webhook signing secret (Console → Settings) and store it as `HF_WEBHOOK_SIGNING_SECRET`.
- [ ] Turn on the training opt-out (recommended).
- [ ] Fund the Higgsfield balance and set an alert threshold.
- [ ] Re-check the template LICENSE (13.2). Optionally, relay the 9.7 questions to Higgsfield support.

### 12.9 Original Phase 0 checklist (superseded by §13; kept for history)

**Setup and brand**

- [ ] **1.1** May we move the project to `C:\dev\artifix` and set `git config --global core.longpaths true` before Phase 1? (Default: yes, pending approval.)
- [ ] **2.2** Which sender domain is verified in Resend, artifix.studio or artifix.ai? (Default: `Artifix <login@artifix.studio>`.)
- [ ] **2.3** Is the accent lime `#d1fe17` or cerulean? Please also send the logo, wordmark, favicon and OG image. (Default: lime.)
- [ ] **2.4** Will you request written permission from Higgsfield to reuse the template code, Quanta tokens and icons, and may we copy them with attribution before permission arrives? (Default: copy with attribution; launch blocked until permission or replacement.)

**Higgsfield account**

- [ ] **3.17** Create separate dev and prod API keys (key id plus secret) and put them in the secrets manager, not in chat. Also send the account concurrency, per-model limits and queue limit.
- [ ] **3.8** Have an org admin reveal the webhook signing secret in Console → Settings before launch, and store it as `HF_WEBHOOK_SECRET`.
- [ ] **8.8** Turn on the Console model-training opt-out.
- [ ] **7.3** Send the account price list, as an export, CSV or screenshot, or sign in yourself in the in-app browser so that we can read it. This blocks `price.ts` and the `model_pricing` seed (Phase 5).
- [ ] **4.3** Are the 10 Template-only paths (Flux 2/3, DoP Lite, Seedance 2.0 Fast/Mini) available to our account, and what are their Playground schemas? (Default: off.)
- [ ] **7.5** Who funds the Higgsfield balance, and at what alert threshold? Does Console offer "automatic payments" (an admin-only billing setting), and do you want them on? Should we ask Higgsfield about invoicing or "pick 3 models" discounts? Note that funds expire one year after they are added.
- [ ] **9.7** Please relay our documentation questions to Higgsfield support: idempotency-key TTL and concurrent duplicates, webhook retry schedule, upload size limits and CORS, estimate coverage and rate limits, model timeouts, the shapes of the extra artifacts, whether undeclared fields are ignored on schemas without `additionalProperties:false`, Kling elements API, audio roadmap, and whether Marketing Studio Image 2.5 equals "GPT Image 2.5".

**Product and pricing**

- [ ] **7.1** Confirm `CREDIT_MARKUP` 1.5 and `CREDIT_USD_VALUE` $0.01, the rounding rule, any minimum charge per job and any per-surface margins. (Default: `ceil(usd × 1.5 ÷ 0.01)`.)
- [ ] **7.7** Send the plans: names, monthly and annual prices, credits per tier, Business seat pricing, top-up pack sizes, free sign-up credits (if any) and launch promotions.
- [ ] **7.10** What is the expiry policy for subscription and top-up credits, and what is the cash refund policy?
- [ ] **4.9** Should Audio stay hidden until Higgsfield documents an audio endpoint? (Default: hidden.)
- [ ] **4.8** Should Seedance 2.5 default to 720p (the API default, cheaper) or 1080p (live parity)? Should Marketing Studio Image default to version 2.5 Flare? Should the Soul resolutions be labelled 720p/1080p, or 1.5K/2K as on the live site? (Defaults: 720p, 2.5 Flare, 720p/1080p.)
- [ ] **4.7** Should Kling 3.0 carry a TOP badge? This is a judgement call. (Default: yes.)
- [ ] **6.4** Should the video page use the template's bottom dock or the live 320px left panel? (Default: the dock.)
- [ ] **6.17** Are Community (which needs a moderation owner) and Effects (which needs authored presets) in v1? (Default: build both if the plan keeps them.)
- [ ] **6.15** Who supplies the launch media (hero, banners, effect previews, empty states), and what budget is there for generating it with our key?

**Legal and infrastructure**

- [ ] **8.9** Send the Terms, Privacy and Cookie texts, the minimum age (the live site uses 18+), the company address for the footer, and the analytics provider (if any). Also name the moderation owner.
- [ ] **1.7** Confirm the hosting provider and its public HTTPS origin (`APP_PUBLIC_URL`). Confirm accounts for MongoDB (with a replica set or Atlas, needed for transactions), Stripe (test mode first), the Cloudflare R2 bucket and its media domain, and Resend.

---

## 13. Lead review: alignment with the build brief

**Date:** 2026-10-25.

Phase 0's research streams proposed several defaults that contradict explicit choices in the build brief. The brief also says to ask the owner only about brand assets, final prices and legal copy. This section restores the brief's decisions. It keeps the research findings the brief could not have known about.

Each entry names the entries it supersedes, and those entries' Status lines point back here.

### 13.1 Scaffold with the brief's command

**Supersedes:** 1.3.

- **Decision:**
  - In the moved project folder, run the brief's command: `pnpm dlx shadcn@latest init -t next -n artifix-studio --no-monorepo -y higgsfield-ai/app-templates/studio`.
  - Diff the generated tree against the reviewed snapshot `2b6343a` (template-notes §0, §12).
  - Delete any `.npmrc` that points at Higgsfield's internal registry.
  - Drop the `prebuild` and `registry:build` scripts.
  - Add `cn` if it is missing.
  - Copy the files the registry item omits (`postcss.config.mjs`, `pnpm-workspace.yaml`, `tests/` and the rest) from the snapshot.
  - If the command fails, or produces a tree that differs materially from the snapshot, fall back to copying the snapshot and record that here.
  - `-n artifix-studio` creates a subfolder (template-notes §0). Run the command from the parent of the moved folder, or from a temp folder, then merge so that `docs/`, `_reference/` and `.gitignore` sit in the app root. `git init` happens after the merge (1.5).
- **Context:** The brief names this command. The research concerns (an unpinned default branch and an unseen `package.json`) are handled by the diff.
- **Status:** Decided.

### 13.2 The template license follows the brief

**Supersedes:** the status of 2.4.

- **Decision:**
  - Use the template, as the brief directs, and keep its attribution comments and the provenance list from 2.4.
  - Re-check for a LICENSE before launch.
  - We do not block launch on written permission. The owner may still ask Higgsfield for it.
- **Context:** Brief §1a license note. The risk itself is recorded in 2.4: there is no LICENSE file and `package.json` is `"private": true`.
- **Status:** Decided.

### 13.3 Environment variable names follow brief §11

**Supersedes:** the names in 2.6, 3.2 and 3.6–3.8.

- **Decision:** Keep the brief's names:
  - `HF_API_BASE_URL`.
  - `HF_CREDENTIALS=key_id:key_secret`. It is validated at boot as `id:secret`, and the header is `Authorization: Key ${HF_CREDENTIALS}`.
  - `HF_WEBHOOK_SECRET`: our own HMAC secret for the webhook URL token.
  - `HF_WEBHOOK_BASE_URL`: the public origin used to build webhook URLs. Empty means reconcile-only local development.

  These are added and documented in `.env.example`:
  - `HF_WEBHOOK_SIGNING_SECRET`: Higgsfield's Standard Webhooks `whsec_…` secret (3.7, 3.8).
  - `HF_MAX_CONCURRENCY` (3.15).
  - optional `HF_EXPIRES_AFTER_SECONDS` (3.9).

  `APP_PUBLIC_URL` is not introduced. The brief's `APP_URL` remains the app origin.
- **Status:** Decided.

### 13.4 Webhook URL token and handler

**Supersedes:** 3.6. **Refines:** 3.7.

- **Decision:**
  - **URL:** `${HF_WEBHOOK_BASE_URL}/api/webhooks/higgsfield?gid={generationId}&t={hex HMAC_SHA256(generationId, HF_WEBHOOK_SECRET)}`, as in brief §3. It is deterministic per generation, so a retry keeps an identical idempotency fingerprint (3.3).
  - **Handler order:**
    1. Check the token in constant time. A mismatch returns 404.
    2. When `HF_WEBHOOK_SIGNING_SECRET` is set, verify the Standard Webhooks signature. An unsigned or invalid delivery returns 400.
    3. Record the event in `hf_webhook_events` (unique `{requestId, status}`, brief §6), keyed on `webhook-id` as well.
    4. Re-fetch `GET /requests/{id}/status` and pass that result, never the payload, to `finalizeGeneration` (brief §3).
    5. Answer 2xx within 10 s.
- **Context:** The brief did not know about documented signing. Its token and re-fetch stay as defence in depth, because deliveries are unsigned until the owner reveals the secret (3.8).
- **Status:** Decided.
- **Open:** The docs forbid credentials in webhook URLs. The token is an opaque HMAC that authorises nothing at Higgsfield, so it should not count as one. Confirm in Phase 3 with the dev key that a URL with query parameters is accepted. The fallback is `gid` only, plus the signature check.

### 13.5 The browser polls a GET route, never a server action

**Supersedes:** the polling bullet in 3.5, and the "only server boundaries" bullet in 5.2.

- **Decision:**
  - `useRuns` polls `GET /api/generations/status?ids=a,b,c` every 3–4 s while anything is in flight, and stops when nothing is (brief §7). The route reads MongoDB only and checks `auth()` and ownership.
  - The server reconciler polls Higgsfield on the documented backoff: 2 s, ×1.5, up to 10 s (3.5).
  - Server boundaries follow the brief:
    - server actions: `submitGeneration`, `cancelGeneration`, and the list, remove and project actions;
    - route handlers: `/api/upload`, `/api/generations/status`, `/api/webhooks/higgsfield`, `/api/webhooks/stripe`, `/api/cron/reconcile` and `/api/auth/[...nextauth]`.
  - The `useRuns` return shape is unchanged (5.2).
- **Context:** Next dispatches server actions one at a time per client. Polling through an action would queue Generate and Cancel behind it, which is the template lesson the brief cites.
- **Status:** Decided.

### 13.6 Hosting and data services follow the brief

**Supersedes:** the status of 1.7.

- **Decision:**
  - Host on Vercel, with Vercel Cron calling `/api/cron/reconcile` every minute behind `CRON_SECRET`.
  - Use MongoDB Atlas (a replica set), Stripe, Cloudflare R2 and Resend.

  This is the brief's stack and Phase 8 plan. Code stays env-driven. The owner creates the accounts and puts the credentials in `.env.local` and in Vercel env, never in chat.
- **Status:** Decided. The accounts are owner actions (§12).

### 13.7 One generator layout: a left control panel

**Supersedes:** 6.3, 6.4, and the generator-layout row of §10.2.

- **Decision:**
  - `/image`, `/video`, and `/audio` once it is enabled, all use the brief §9 layout, which matches the live `/ai/video`:
    - **Left panel:** a control panel that scrolls on its own and has a sticky Generate footer. It is 320 px wide at 1440 on the live site; the brief's "about 380 px" is the upper bound. The width is the token `--gen-panel-w`, default 320 px.
    - **Right canvas:** History and How it works, plus the feed.
  - **Tabs:**
    - Video: Create Video, Edit Video, Motion Control.
    - Image: Create, Edit.
  - **Built from template parts:** the model picker, the `PromptBox` pieces, `PillSelect`, `SettingsDialog`, `AssetLibraryModal` and the Generate→Cancel CTA, all driven by one controlled state. `layouts/AGENTS.md` ("do not fork state; infer the input mode from media") therefore still holds within a tab.
  - **Mobile (brief §9):** the panel stacks above the feed, and Generate becomes a bottom sticky bar.
- **Context:** The brief specifies this layout for every generator page. The live image page uses a bottom dock instead (ui-inventory §4.2). We follow the brief, so both generators share one layout. The template's `StudioPromptBox` dock stays available, but it is not the generator layout.
- **Status:** Decided.

### 13.8 Mobile navigation is a sheet

**Supersedes:** the mobile bullet of 6.1.

- **Decision:** Below 768 px the top nav collapses into a sheet (brief §9), and the credit pill stays reachable. The live site's 5-slot bottom tab bar (ui-inventory §3.4) is not copied. On generator pages, the sticky Generate bar (13.7) is the only bottom bar.
- **Status:** Decided.

### 13.9 v1 scope follows brief §9 and §13

**Supersedes:** 4.11, 6.17, the `/ads-studio` and `/characters` rows of 6.16, and the Characters wording in 4.2 and 4.10.

- **Decision:**
  - **Community and Effects are in v1,** as the brief lists them: `/community`, `/g/[id]`, `/effects` and `/effects/[slug]`. Moderation uses the brief's report button and the admin queue.
  - **Soul ID character training is v2** (brief §13: a `characters` collection plus a training flow).
    - There is no `/characters` page in v1.
    - `custom_reference_id` and `custom_reference_strength` are hidden on the Soul entries.
    - The documented endpoint stays recorded in model-catalog for v2.
  - **Ads Studio is an Image picker entry under Create,** not a dedicated page:
    - the prompt is the brief;
    - `niche`, `target_audience` and `language` live in `SettingsDialog`, through a new, backward-compatible `text` setting kind;
    - `aspect_ratio` is a pill, and `batch_size` runs from 1 to 8;
    - it takes up to 10 product reference images;
    - its indexed `images[]` and `errors[]` land in the normal feed.
  - **Routes:** the brief §9 table plus `/admin` and `/legal/*`. `/audio` is routed (13.21).
- **Status:** Decided.

### 13.10 Console-documented models are eligible

**Supersedes:** 4.4 for the console ids, and model-catalog U17, U18, U27 and U28.

- **Decision:**
  - Brief §0 rule 2 allows models taken from "the console model list". `llms.txt` also says that model discovery and model-specific docs start at the console.
  - The public console (open.higgsfield.ai, read signed out) serves a page for each of these models, carrying `docs_enabled: true`, `availability_state: "available"`, an `input_schema`, and model docs that name the REST URL. For example, `kling-video/v4.0/text-to-video` in `docs/research/console-2026-10-24/app-model-kling4-t2v.json`.
  - These ids therefore get a new status, **Console-documented**: Kling 4.0 ×4, Genjutsu Lite ×2, AI Influencer, and Soul 2.0 image-to-image.
  - In Phase 4 we fetch each model's public console page and store its schema next to the docs schemas, with the console URL as the source comment. The models ship as Live entries once they pass the same mapper tests.
  - Three live-only tiers that 4.4 had missed stay Unverified: Seedance 2.5 Draft, Veo 3.1 Fast and Gemini Omni Flash 1.1 Extend (model-catalog U29–U31).
- **Context:** Kling 4.0 is a current headline model. Excluding a model whose official console docs exist would contradict the brief.
- **Status:** Decided.

### 13.11 We verify the Template-only paths ourselves

**Supersedes:** the status of 4.3.

- **Decision:** The 10 Template-only paths stay off until both of these hold:
  1. a `POST /estimate` with our dev key succeeds for the path;
  2. a schema source exists, either a console model page or the Playground.

  We check this in Phase 4, with no owner action needed. The public console lists none of these paths, so they will probably stay off.
- **Status:** Decided.

### 13.12 Catalog defaults

**Supersedes:** the statuses of 4.7 and 4.8.

- **Decision:**
  - Seedance 2.5 defaults to 720p, the API default and the cheaper option.
  - Marketing Studio Image defaults to version 2.5 Flare.
  - The Soul resolutions keep their documented labels, 720p and 1080p.
  - Kling 3.0 carries the TOP badge.

  All four are catalog metadata, so they can change without code.
- **Status:** Decided.

### 13.13 Pricing: the brief's pure price function, seeded from the public console price list

**Supersedes:** 7.1, 7.3 and 7.4, and model-catalog §7.4.

- **Decision:**
  - **Price function:** `lib/billing/price.ts` exports the brief's pure `priceFor(modelId, settings, media)`, which returns `credits = ceil(hfUsdCost × CREDIT_MARKUP / CREDIT_USD_VALUE)`. It is unit-tested and used by both the Generate button and `submitGeneration`, which never trusts a client price.
  - **Price rules:** `hfUsdCost` comes from rules in `model_pricing`. A rule can be per output second, per image, per source second (Genjutsu), or Seedance's documented video-token formula.
  - **Seed:** the rules are seeded from the current (sale) column of the public console price list, read signed out on 2026-10-24 at open.higgsfield.ai/pricing. The snapshot is in `docs/research/console-2026-10-24/`.
  - **Overrides:** the owner can override any rule in `/admin` (brief §9).
  - **Refresh:** we re-pull the snapshot before launch and whenever the guard below fires.
  - **Guard:** once a key is configured, `submitGeneration` also calls `POST /estimate/{path}` with the exact body.
    - If `ceil(estimate × markup / credit value)` exceeds `priceFor` by more than 2% (configurable), the submit is refused with `PRICE_CHANGED`. Nothing is debited, the operator is alerted to update the rule, and the UI refreshes the price.
    - If `/estimate` errors, `priceFor` stands.
    - We never charge more than the price shown.
- **Context:** The brief asks for exactly this function, priced from "the console price list". The research assumed the price list needed a login; it does not. Account prices can only be lower than the public ones (the console mentions sign-up discounts), so the public sale price is a safe base, and the guard catches the end of a sale.
- **Status:** Decided.

### 13.14 Plans and top-ups follow brief §8

**Supersedes:** 7.7 and 7.8.

- **Decision:**
  - **Plans:** Free (the sign-up bonus only), Starter, Plus and Ultra.
    - Each paid plan is sold monthly and annually. Annual shows "20% OFF" and a per-month equivalent.
    - Each plan has a monthly credit allowance and a concurrency limit.
  - **Top-ups:** one-time packs (small, medium and large), shown in a top-up section on `/pricing`. Higher plans get more credits per dollar.
  - **No Business or seat plans:** teams are out of scope (brief §13).
  - **Page layout:** follows ui-inventory §4.7: the billing toggle, plan cards with Most popular / Best value badges, the comparison table, the top-up section and the FAQ.
  - **Amounts:** they stay `{{TBD}}` in `lib/billing/plans.ts` until the Phase 5 checkpoint, as the brief says.
- **Status:** Decided. The numbers come at Phase 5.

### 13.15 Credit buckets follow brief §7

**Supersedes:** the status of 7.10. **Rewords:** 7.2.

- **Decision:**
  - Subscription credits are reset to the plan allowance on each paid invoice.
  - Top-up credits never expire.
  - Subscription credits are spent first.
  - Both of these behaviours are config flags.
  - Failed, nsfw and canceled runs are refunded through the ledger.
  - `charge.refunded` claws back top-up credits, never below 0, and flags the account for review (brief §8).
  - The ledger uses the brief's debit and refund entries with a unique `{reason, refType, refId}`. 7.2's reserve/capture/release maps onto them: debit at submit, refund on failure, and no separate capture entry.
- **Status:** Decided.

### 13.16 Launch media

**Supersedes:** the status of 6.15.

- **Decision:** As brief Phase 7 says, we generate the hero, effect covers and empty-state media with the app and our key. At the Phase 7 checkpoint we bring the shot list and its estimated cost, before generating.
- **Status:** Decided.

### 13.17 Owner account actions are a pre-launch checklist, not open questions

**Supersedes:** the statuses of 3.8, 3.17, 7.5, 8.8 and 9.7.

- **Decision:** These are owner actions in owner accounts, listed in §12 under "Before launch":
  - reveal the webhook signing secret;
  - turn on the training opt-out (recommended);
  - fund the Higgsfield balance and set an alert threshold;
  - create the production key.

  Relaying the 9.7 questions to Higgsfield support is optional, because each gap has a conservative default.
- **Status:** Decided.

### 13.18 Legal copy

**Supersedes:** the status of 8.9.

- **Decision:**
  - As the brief says, `/legal/terms`, `/legal/privacy` and `/legal/acceptable-use` ship as placeholders, which the owner replaces in Phase 7.
  - Defaults: an 18+ consent checkbox at first sign-in, and no analytics until a provider is named. The consent banner still ships (brief §9).
- **Status:** Decided. The texts are owner input at Phase 7.

### 13.19 Uploads keep R2 as the store, a deliberate deviation from brief §3

**Confirms:** 3.10.

- **Decision:** Keep 3.10.
  - The brief's upload flow (a browser PUT to Higgsfield's signed URL, with `public_url` in request bodies) would lose every upload within 7 days. The docs say upload URLs expire after 1 hour and the files are deleted within 7 days. That would break the Uploads tab and "Recreate".
  - The `/api/upload` ticket contract therefore stays exactly as the template defines it, but the ticket is an R2 presigned PUT.
  - Model inputs are R2 HTTPS URLs. The docs reserve the presign for media "not already available through a public HTTPS URL".
  - Higgsfield's presign is the server-side fallback if a model rejects an R2 URL.
  - The `uploads` collection (brief §6) records the R2 objects.
- **Status:** Decided. Validate with the dev key in Phase 3. Flagged to the owner in the Phase 0 report.

### 13.20 Owner answers on the Phase 0 questions

**Date:** 2026-10-25. **Supersedes:** 1.1 (the folder), 2.2 and 2.3, and the lime values in 6.12 and brief §9.

- **Project folder (the owner delegated it):** `C:\Users\josia\Documents\Artifix`, 32 characters, next to the owner's other projects in Documents. `git config --global core.longpaths true` is set as well.
- **Accent: cerulean,** with `--primary` set to `#1DACD6`.
  - Contrast: about 7:1 against the `#131416` background, and about 7.9:1 for black text on the colour. White text on it fails at about 2.6:1, so the Generate CTA keeps dark text, as the lime one did.
  - Phase 1 replaces the Quanta lime scale with an OKLCH cerulean ramp (50–950) by remapping the tokens, not forking them. It includes the 8%, 14% and 24% alpha tints, the CTA's gloss and bevel colours, and a cerulean focus ring.
  - The magic-link email button is cerulean.
  - ui-inventory keeps its lime values, because they are observations of the live site.
  - **Alternatives considered:** classic cerulean `#007BA7`, which is too dark on our background (about 3.9:1) and needs white text; Pantone Cerulean `#9BB7D4`, which is too pale to carry a CTA.
- **Sender (the owner delegated it):** `EMAIL_FROM = Artifix <login@artifix.ai>`. One domain then serves the site, support and sign-in mail, which helps trust and deliverability. artifix.ai has to be verified in Resend (SPF/DKIM). A sending subdomain such as `mail.artifix.ai` is an env-only change if separate reputation is wanted later.
- **Logo:** a clean "Artifix" placeholder wordmark until the owner sends assets.
- **Status:** Decided by the owner.

### 13.21 Audio is visible in v1

**Date:** 2026-10-25, owner decision. **Supersedes:** 4.9, the Audio wording in 6.2 and 6.16, and the `/audio` note in 13.9.

- **Decision:**
  - **The surface ships:** Audio is in the top nav and `/audio` is routed with the shared generator layout (13.7). The feed shows audio tiles with a player, `/assets` gets an Audio tab, and `Surface` is `"image" | "video" | "audio"`. The status parser already accepts `audio` and `audios[]`, which concepts/requests documents.
  - **The picker is catalog-driven:** every audio-output model from an accepted source (the docs, a console model page or a template file) appears automatically.
    - Phase 4 re-checks the docs and the console for audio models.
    - Availability is per account, so the owner also checks the signed-in console when creating the key (§12).
  - **We still never fake a model.** No invented audio paths. We do not use the CLI's job-set API, which runs on a user login (`higgsfield auth login`), not an API key. We do not use the SDK's Agent API preview either, which needs special access.
  - **Until a verified audio model exists,** `/audio` shows an honest state instead of a Generate button:
    - the layout and the (empty) audio library;
    - a short line saying audio generation isn't available yet;
    - working links to video models that generate sound natively: Seedance 2.5, Kling 3.0 with `sound`, Wan 3.0, LTX-2.5, PixVerse V6 and Cinema Studio 4.0.

    There is no disabled Generate button and no fake picker entry. Once an audio model is verified, the page becomes the full generator with nothing more than that model's file.
  - **A second provider is the only other route.** Audio generation before Higgsfield exposes it would need a separate audio API, which breaks the brief's locked rule of "Higgsfield API for every generation". We do not do that without the owner's go-ahead.
- **Context:** On 2026-10-24 the docs listed 0 audio workflows and the public console reported audio = 0. The CLI's audio job types need a user login.
- **Status:** Decided by the owner (Audio is visible). Its content depends on Higgsfield.

### 13.22 Phase 1 outcome: recorded deviations and review fixes

**Date:** 2026-10-25. **Supersedes:** the pnpm 10.x wording in 1.2, and the "OKLCH 50–950" wording in 13.20. **Refines:** 8.3, 8.4, 8.8 and brief §6, §10.

- **Toolchain and env (brief §0 rules 3–4):**
  - `package.json` pins `pnpm@12.15.0` (corepack), not a 10.x release; every script runs with it. `engines.node` is `>=22.18`, the first release whose type stripping runs `pnpm test` and `pnpm db:init` unflagged.
  - `SKIP_ENV_VALIDATION` is a build-only variable that is not in brief §11. With `=1`, a production boot skips the missing-variable checks and warnings; invalid values still throw.
  - Production boot requires only the features in `PRODUCTION_FEATURES` (`lib/env-schema.ts`). The list is empty in Phase 1. Phase 2 adds auth and database, Phase 3 higgsfield, r2 and cron, and Phase 5 stripe. `webhooks` is never required, because empty means reconcile-only (brief §11). Every other gap only warns.
  - An unset `APP_URL` falls back to `PRODUCTION_URL` (`https://artifix.ai`) in production, with a boot warning, and to `http://localhost:3000` otherwise. `app/layout.tsx` reads it through `getEnv()`.
  - `HF_API_BASE_URL` must be https; plain http is allowed only for loopback mocks. `MONGODB_URI` must name a host after its userinfo, because the driver echoes a hostless URI, password included, in its parse error. `pnpm db:init` also masks credentials in every driver message (`lib/db/redact.ts`).
  - New devDependency: `mongodb-memory-server`, used by the db-init and library tests only.
- **Tokens:** the cerulean ramp is hex on Quanta's own 100–1200 scale, with alpha steps, added next to the lime primitives. The theme's brand tokens point at it, so components keep their Quanta token names and nothing forks. It is not OKLCH 50–950.
- **Database (brief §6 deviations):**
  - `generations.user_recent` is `{userId:1, createdAt:-1, _id:-1}`, a superset of the brief's `{userId, createdAt:-1}`. Its prefix serves every brief query, and the history cursor's `_id` tie-break then walks the index instead of sorting in memory.
  - `rate_limits.key_unique` stays. Keys carry their window start (`magic-link:email:<hash>:<windowStartMs>`), so a lagging TTL monitor never blocks the next window.
  - `uploads` gains `status` (`pending` | `complete`) and `expiresAt` (pending only), with a TTL index `pending_ttl`. `/api/upload` records a pending row for each ticket it issues. `recordUpload` completes only that user's pending row, matching URL and type, so a client cannot claim a URL we never issued (8.3). Our size limits (brief §3): images 10 MB, videos 200 MB, audio 50 MB, checked in the browser and in `recordUpload`. The Phase 3 R2 presign enforces them as content-length.
  - `generations` gains `deletedAt`. Deleting a generation is a soft delete that keeps `hfRequestId` for the Phase 3 platform `DELETE` (8.8). Only terminal runs can be deleted; `pending_submit`, `queued` and `in_progress` runs are still tracked at Higgsfield.
  - db:init also indexes the Auth.js adapter's collections, which `@auth/mongodb-adapter` does not index itself: `users.email`, `accounts {provider, providerAccountId}`, `sessions.sessionToken` and `verification_tokens {identifier, token}`, all unique.
- **Generation boundary:**
  - `submitGeneration` accepts as media only https URLs of the user's complete uploads or of outputs of the user's own, undeleted generations (8.3). Anything else is refused before any record or platform call.
  - A cancel of a run that already finished is refused, as the platform refuses it, so the browser never relabels a completed tile "Canceled".
  - If the accepted request id cannot be written after three attempts, the submit answers that the run was sent but cannot be tracked. The run stays `pending_submit` for the Phase 3 reconciler, which resubmits it with the same Idempotency-Key.
  - The 10 Template-only paths (4.3, 13.11: Flux 2, Flux 3, DoP, Seedance 2.0 Fast and Mini) are filtered out of `MODELS` by `UNVERIFIED_MODEL_IDS` in `generation/catalog/index.ts`. `getModel` refuses them, so the server never submits them. The files stay installed as evidence.
  - No model shows the Higgsfield logo (brief §1d). Soul and DoP have no icon, and `public/model-icons/higgsfield.svg` is gone.
- **Security headers and bundle check (brief §10):**
  - Every route sends `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` and `X-Content-Type-Options: nosniff`, plus HSTS in production. The full CSP grows with the R2, Higgsfield CDN and Stripe.js hosts.
  - `pnpm build` runs `scripts/check-client-bundle.mjs` after `next build`. It fails the build if `.next/static` holds a Stripe `sk_`/`rk_` key, a `whsec_` secret, a credentialed MongoDB URI, a `Key id:secret` header, a `SECRET_KEYS` variable name or any secret value set in the build env.
- **Accepted as is:** `createProject` with an id another user owns answers "Could not create the project", while a free id succeeds. Project ids are client-chosen UUIDv4s, so this existence oracle reveals nothing guessable.
- **Deferred:**
  - **Status poll (Phase 3, before accounts go live):** `getGenerationStatuses` still asks Higgsfield for every owned in-flight run on each call, with no per-user throttle. Phase 3 replaces it with the DB-only `GET /api/generations/status` (13.5), which polls by generation id so `pending_submit` runs resolve in the browser too, plus the reconciler. If Phase 2 ships accounts first, it must add a per-user throttle.
  - **Signed-out dead ends (Phase 2):** Generate, Upload and New project end in a "Sign in to …" error with nothing to click, and New project briefly opens a project that is then rolled back. Phase 2 routes all three to the auth modal and keeps the dock state (6.7, 8.7).
- **Open:**
  - ~~The 13.1 scaffold outcome and the 2.4/13.2 provenance list are not recorded yet.~~ Done in 13.23 and `docs/template-provenance.md`.
  - The project root has no `.git`: moving the folder did not copy one. `git init` (1.5, 13.1) waits for the owner's go-ahead.
- **Status:** Decided, except the Open items.

### 13.23 Scaffold outcome (13.1 carried out)

**Date:** 2026-10-25.

- **Command:** `pnpm dlx shadcn@latest init -t next -n artifix-studio --no-monorepo -y higgsfield-ai/app-templates/studio`, run with pnpm 12.15.0 in a temporary folder, then merged into the project root. The `-n` subfolder was flattened, and `node_modules` and the scaffold's own `.git` were not copied.
- **Diff against the reviewed snapshot `2b6343a`:** every template file was identical apart from line endings (the reference clone has CRLF). Only the 8 files the scaffold itself generates differed: `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `components.json`, `app/globals.css`, `README.md`, `.gitignore` and `.prettierignore`.
- **Reverted or replaced from the shadcn `-t next` base:**
  - the light/dark default CSS variables appended to `globals.css`, which would have overridden the Quanta dark theme;
  - `components/theme-provider.tsx` and its `next-themes` and `radix-ui` dependencies, because the template is dark-only and uses Base UI;
  - the `new-york` style in `components.json` (back to `base-nova`);
  - `tsconfig.json`, `.prettierignore` and `.gitignore`, which now carry the template's entries plus ours.
- **Restored:** the template's `tests/`, which the registry item does not ship. We wrote our own `package.json` with the template's dependency set.
- **Versions:** Next 16.3.8, React 19.2.8 and eslint-config-next 16.3.8, as the template pins them per brief §0. The scaffold had pulled Next 16.4.2 and React 19.3.1.
- **Lockfile:** installed from the template's lockfile, so the tested versions are kept.
- **Not shipped by the registry:** `.npmrc`, which points at Higgsfield's internal registry. Nothing to delete.
- **Excluded from tooling:** `_reference/` and `docs/` are excluded from `tsc` and ESLint.
- **Provenance:** `docs/template-provenance.md` lists every file derived from the template (unchanged or modified) and every template file we removed. Regenerate it whenever template-derived files change.
- **Status:** Decided.

### 13.24 Phase 2 (auth) and Phase 4 (catalog) outcomes

**Date:** 2026-10-25. The owner asked us to run straight through the phases. **Refines:** 6.7, 8.6, 8.7, 13.10, 13.18 and 13.22.

**Auth (Phase 2)**

- **Stack:**
  - `next-auth@5.0.0-beta.32`, which supports Next 16. Auth.js v5 is still published as a beta, and the brief asks for v5.
  - `@auth/mongodb-adapter@3.11.3` (this is why mongodb stays on ^6), `resend@^6` and React Email. `@react-email/components` is marked deprecated upstream but still works; revisit before launch.
  - Database sessions. The session exposes only `id` and `role`.
- **Local development without the owner's accounts:**
  - `pnpm db:dev` runs a persistent single-node replica set on 127.0.0.1:27017 (`.data/mongo`).
  - Without `AUTH_RESEND_KEY`, outside production, magic links are written to `.data/dev-mail` and logged once.
  - Production requires the `auth` and `database` features (`PRODUCTION_FEATURES`).
- **Magic-link policy:**
  - It runs in `callbacks.signIn`. The IP is counted before the mailbox, and the mailbox key ignores `+tags` and Gmail dots.
  - Disposable domains are refused.
  - A refusal redirects exactly like a sent link and stores no token.
  - The 18+/Terms/Privacy consent checkbox appears on every request, and `termsAcceptedAt` is stored.
  - Sessions and verification tokens expire through TTL indexes.
- **Resume after sign-in:**
  - The pending action is bound to a nonce, the email and the path, lasts 60 minutes, and is stored in localStorage.
  - Generate continues automatically (brief §5). Upload and New project re-open their pickers, because browsers need a click to open a file picker.
- **Per-user limits:** submit 10/min, status 30/min (above that, database-only answers), uploads 20/min and 200/h. This closes the status-poll throttle item deferred in 13.22.
- **Account setup:** account initialization is transactional, and it is retried at sign-in while `role` is missing.
- **Layout:** `StudioTemplate` is now an async server component. The auth gate is scoped to the studio until the Phase 6 global header mounts it app-wide.
- **Legal pages:** `/legal/terms`, `/legal/privacy` and `/legal/acceptable-use` exist as placeholders (13.18).

**Catalog (Phase 4)**

- **Model files:** 47 `defineModel` entries.
  - Each one cites its source URLs and carries a status, provider, description in our words, best-for text, badges, category and generator tabs.
  - The generic template factories are gone (4.1).
- **Request validation:** an ajv harness validates every request the catalog can produce against the docs or console JSON schema. `tests/catalog-coverage.test.mjs` proves that every documented v1 workflow is reachable.
- **Console-documented models imported** (13.10):
  - Kling 4.0, all 4 workflows;
  - `higgsfield/ai-influencer`;
  - `higgsfield-ai/soul/v2/image-to-image`.

  Genjutsu Lite stays Unverified (U28), because its console records have `docs_enabled: false`.
- **Lookups:** `/api/lookups/[source]` serves the Soul 2.0 / Soul Standard style lists, the Marketing Studio presets and the Genjutsu Restyle presets (3.14). It uses the server key and is signed-in only. As a result, Restyle and Marketing Studio Preset mode ship.
- **Generator tabs before Phase 6:** until the left-panel generator (13.7) lands, the dock carries a Generator tab pill (Create, Edit, Motion Control). A Mode pill appears only when two modes in a tab take the same media.
  - The Edit tab always needs an attachment.
  - With Qwen, turning Prompt extend off also sends Thinking off.
- **Deferred to Phase 6 UI:**
  - the Kling 3.0/O3 multi-shot editor;
  - Recraft colour palettes;
  - Wan 3.0 document input and `link_url`;
  - picker badges and description rendering.

  Each unsent field and its reason is listed in `tests/catalog-omitted.test.mjs`.
- **Status:** Decided.

### 13.25 Phase 3 (generation core) outcome

**Date:** 2026-10-25. **Refines:** 3.1, 3.3–3.5, 3.9–3.13, 3.15, 8.3, 8.4, 8.8, 13.4, 13.5, 13.19 and 13.22 (its deferred status-poll item is now done).

**Higgsfield client (`lib/higgsfield/`, server-only).**

- `client.ts` (submit, status, cancel, deleteRequest, estimate, createUpload, lookup), `errors.ts`, `parse.ts`, `types.ts`, `webhook.ts`, `inputs.ts` and `config.ts`. `generation/platform.ts` and `generation/platform-config.ts` are gone.
- Submit retries follow 3.4: network errors, timeouts and 500/502/503/504 with 1/2/4 s backoff (0.5× to 1.5× jitter), at most 4 attempts within 60 s, with the same key and the same persisted bytes. A 429 waits for `Retry-After` (else `detail.retry_after_seconds`, else 5 s) and resends. 429 waits do not count as attempts but stay inside the 60 s deadline, and a 429 past it is a definite rejection, because nothing was created. 3xx and 4xx answers are never retried. A 2xx without `request_id` counts as unclear.
- The key only ever goes to `HF_API_BASE_URL`. Stored `status_url` and `cancel_url` values are reduced to their request id and called on our base URL, so a receipt naming another host can never receive the key. Requests use `redirect: "manual"`.
- User messages stay neutral (3.12): 401 and 403 read as "unavailable"; 404, 423 and 503 as "model not available" (a 503 `admission_control_unavailable` as "busy"); validation lists as field messages. Operator alerts are `[higgsfield][alert]` error lines with the status, code and correlation id.
- Unknown statuses are stored raw in `hfStatus`, treated as still running, and alerted. A 404 from the status endpoint means the request is gone and was not charged, so the run fails and is refunded.

**Submit (`lib/generations/submit.ts`).**

- One transaction:
  1. write `users.lastSubmitAt`, so one user's concurrent submits write-conflict and run one after the other;
  2. check the per-user cap, then the account-wide soft cap;
  3. insert the run as `pending_submit`;
  4. debit the price.

  A missing user document refuses the submit.
- Caps until Phase 5 sets them per plan (`concurrencyLimit`): image 4, video 2, audio 2, which are the brief's Starter numbers. The account-wide cap is 8 × `HF_MAX_CONCURRENCY` runs in flight (3.15). Our own waiting queue (3.15's "jobs wait") is not built: over a cap, the submit is refused with a plain message.
- Price seam: `priceForSubmission()` returns 0. The debit takes one bucket, subscription first, else top-up; Phase 5 may split a debit across buckets. The refund mirrors the debit entry.
- An unclear outcome comes back to the browser as a running run (`pending_submit`, tracked by generation id) instead of an error, so the user does not resubmit a run that may already exist.
- The generation's `submission` field holds the serialized body, webhook URL, `Hf-Expires-After`, the attempt count and the last attempt time (3.3).

**Finalize, copies and refunds.**

- `finalizeGeneration({requestId} | {generationId})` always re-fetches the status.
- A run turns `completed` only after every output is in our storage, so the feed never shows a Higgsfield URL for a copied output. Until then it stays `in_progress` with `hfCompletedAt` and a copy state per output (`sourceUrl`, `copiedAt`, `copyAttempts`). One copier at a time holds a 3-minute lease.
- If copies still fail 5 minutes after Higgsfield completed (or at the 15-minute timeout), the run completes on the Higgsfield URLs with `copyPending`, and an alert is logged. The reconciler keeps copying until `expiresAt` and swaps each URL as its copy lands. A run Higgsfield completed is never failed or refunded.
- Metadata: images get width and height from `image-size` (EXIF rotation applied); videos get dimensions from the requested aspect ratio and resolution, and `durationSec` from the duration setting; audio gets `durationSec`. Extra artifacts (`zip`, `mov` and the rest) are not copied; their field names are recorded on the run.
- A terminal failure and its refund run in one transaction. Tile texts: nsfw "Blocked by content filter.", canceled "Canceled", failed the platform's `error` (else "The generation failed."), plus lost and timed-out texts. " Credits refunded." is appended only when the run cost credits. With a price, the nsfw text is exactly the brief's "Blocked by content filter. Credits refunded.", and free runs never claim a refund.

**Webhook (13.4).** `POST /api/webhooks/higgsfield?gid={generationId}&t={hex HMAC-SHA256(generationId, HF_WEBHOOK_SECRET)}` runs these steps:

1. Token: a constant-time check, else 404.
2. Signature: Standard Webhooks when `HF_WEBHOOK_SIGNING_SECRET` is set, else 400.
3. Envelope: `request_id` and `status` must be present, else 400. A request id that differs from the run's is a 400. A run without a request id adopts it: the token proves the URL is ours, and the re-fetch proves the request is our account's.
4. Dedupe: `hf_webhook_events` on `{requestId, status}`, with the `webhook-id` and a `processedAt` mark. A redelivery after one of our failures is processed again; a redelivery of a processed event answers 200.
5. Re-fetch the status and finalize, then answer 200. The output copy runs after the response through Next's `after()`.

It answers 503 only for our own transient failures (the database, the status re-fetch).

**Reconciler.** `/api/cron/reconcile` is called by Vercel Cron every minute (`vercel.json`) with `Authorization: Bearer CRON_SECRET`, and answers 404 when `CRON_SECRET` is unset. Each tick works in this order, batch-limited, with a 40 s budget (the route's `maxDuration` is 60 s) and 4 items in parallel:

1. Timeouts (batch 25): runs still in flight 15 minutes after creation get one last re-fetch. A run that is still queued is canceled at Higgsfield (free); then the run is failed and refunded. A run Higgsfield completed completes on the platform URLs instead.
2. Unclear submits (batch 10): `pending_submit` runs 2 minutes after their last attempt are resubmitted with the persisted body and key (15 s budget, 2 attempts). Accepted: `queued` with the replayed request id. A definite refusal: failed and refunded. Unclear: retried on a later tick.
3. Stale runs (batch 25): `queued` and `in_progress` runs with no update for 3 minutes (every tick when webhooks are off) are finalized, each at most once every 50 s.
4. Copies (batch 10): completed runs with copies pending, until `expiresAt`.
5. Purges (batch 25): deleted runs not purged yet.

Development has no Vercel Cron, so `instrumentation.ts` starts the same reconciler in-process under `next dev`. When webhooks are off, it re-fetches every run in flight every 3 s (close to the documented 2–10 s cadence); otherwise it runs once a minute. Vercel's per-minute crons need a Pro plan (Hobby allows daily crons only), which the owner checks before launch.

**Status route (13.5).**

- `GET /api/generations/status?ids=` takes up to 50 generation ids (UUIDv4), reads MongoDB only, and answers `{ items: [{ id, status, outputs, error }], notFound }`, with outputs only for completed runs. Ids that are not the caller's are listed in `notFound`; when none is theirs, the answer is 404.
- `USER_RATE_LIMITS.status` rises from 30 to 60 a minute, because the poll now runs every 3–4 s per tab. Over it, the route answers 429 with `Retry-After`, and the poller backs off, doubling up to 30 s.
- The poller pauses while the tab is hidden and never fails a run on network errors: only the server decides terminal states.
- A user-triggered `refreshGeneration` server action re-fetches one run (10 a minute). The Phase 6 UI can add its button.

**Cancel and delete (3.13, 8.8).**

- `cancelGeneration({ id })` POSTs the stored cancel URL. 202: canceled and refunded. 400: "already started"; the run is marked `in_progress` and keeps being tracked. A `pending_submit` run has no request id yet and is refused with "still being sent".
- Deleting a finished run soft-deletes it, deletes its storage objects (only keys under the owner's prefix) and calls `DELETE /requests/{id}`. Whatever fails stays `purgePending` for the reconciler.

**Storage (`lib/storage/`).**

- R2 through the S3 API: path-style, region `auto`, and checksums only when an operation requires them, because the SDK's default CRC32 parameters would end up in presigned URLs, which a browser PUT cannot satisfy. Copies stream into PutObject with the source's Content-Length; a source without one is buffered, up to 256 MB. Outputs are capped at 2 GB.
- Upload tickets are presigned PUTs signed for the exact Content-Type and Content-Length, valid for 15 minutes, at `u/{userId}/uploads/{uuid}.{ext}`. `/api/upload` now needs `{ contentType, bytes }` (`generation/upload.ts` sends the file size); the ticket shape is unchanged. `recordUpload` also requires the stored object to exist with the signed size.
- Development without R2 (never production) uses `.data/media` behind `app/media/[...key]/route.ts`: GET and HEAD with byte ranges, and PUT with an HMAC over the key, type, size and expiry. The route answers 404 in production, which requires the `higgsfield`, `r2` and `cron` features (`PRODUCTION_FEATURES`).
- Plain http on loopback hosts is accepted outside production only, in four places: `HF_API_BASE_URL` and `HF_WEBHOOK_BASE_URL` (the env schema refuses http in production), upload tickets (`upload-contract.ts`) and model inputs (`requireOwnedMedia`). A loopback webhook base is attached only when the API base is the loopback mock too, because the real API rejects webhook URLs that are not https.
- `ensureFetchableInput` (`lib/higgsfield/inputs.ts`, the 13.19 fallback) re-hosts an input through `POST /files/generate-upload-url`. It runs only for inputs the real API certainly cannot reach: the development store's `http://localhost` URLs. For R2 URLs it stays unused until a real key shows a rejection, for three reasons:
  - the docs do not say how a rejected input URL surfaces (a 4xx at submit, or a later `failed`);
  - the only signal would be a human-readable message, which the docs say not to parse for business decisions;
  - public R2 URLs are exactly what the docs ask for.

**Logging (8.4).** The dev server's own logs printed server-action arguments (prompts) and request URLs (the webhook token, signed upload URLs). `next.config.ts` turns server-function logging off and leaves those paths out of request logging.

**Open, needing a real key:**

- whether Higgsfield accepts a webhook URL with `gid` and `t` query parameters (13.4 Open; the fallback is `gid` only, plus the signature);
- whether models accept R2 input URLs (13.19);
- the per-model server timeouts, against our 15-minute timeout (higgsfield-api §22, question 12);
- the real shapes of extra artifacts.

- **Status:** Decided. Refined by 13.26 (submit outcomes, the 15-minute rule, copies, 404s, copy sources).

### 13.26 Phase 3 review fixes

**Date:** 2026-10-25. **Refines:** 3.4, 3.5, 3.9, 3.13, 8.3 and 13.25 (its retry, timeout, copy, 404, storage and poller bullets), and the 15-minute rule of brief §7.

An independent review of Phase 3 found four major and eight minor problems. Each is fixed here, with a regression test in `tests/generation-review.test.mjs`, `tests/storage-review.test.mjs`, `tests/higgsfield-client.test.mjs`, `tests/poll.test.mjs` or `tests/generation-lifecycle.test.mjs`.

**Submit outcomes (finding A).**

- An attempt is *unclear* when it ends without a readable answer: a network error, a timeout, a 5xx, or a 2xx without `request_id`. Once any attempt of an intent was unclear, the request may exist, so no later refusal can prove otherwise. The client then throws every later 3xx/4xx with `afterUnclear`, and `isDefiniteRejection` is false for it.
- A refusal is *definite* (failed and refunded at once) only on a clean history: a 3xx/4xx while no earlier attempt was unclear. A 409 and the 422 idempotency mismatch are never definite. The mismatch means the key was already used, so a request exists: it raises a bug alert, never a refund.
- **Deviation from the lead's wording** ("only 400/401/422 on a first, clean attempt"): on a clean history, 403, 404, 423 and a 429 past the budget are definite too. The docs make each of them a refusal before acceptance, and no earlier attempt exists that could have created anything. The money outcome is the same either way; the user hears at once instead of after 15 minutes. After an unclear attempt, every one of them, 400/401/422 included, is unclear, as the lead asked.
- The reconciler's resubmits always follow an unclear submit (`afterUnclear: true`), so a resubmit's refusal never refunds. The run stays `pending_submit` until the 15-minute rule closes it.
- A 429 on an unclear submit persists its Retry-After (at most 10 minutes) as `submission.nextAttemptAt`. The resubmit step and the last look honour it on a later tick.
- A 429 waits at least 1 s, even for a Retry-After of 0 or a past date, and at most 5 times per call, within the deadline.
- A late accept for a run we already closed (the orphan path) is canceled at Higgsfield, which is free while it is queued. The alert carries the cancel's outcome (`canceled`, `already_started` or `unreachable`). A webhook for a run closed before its receipt arrived is alerted too.

**The 15-minute rule (finding B, the lead's product decision).** The brief's rule stays for runs Higgsfield is not confirmably working on, but we never refund and discard work Higgsfield is doing or has done. Fifteen minutes after creation, every run still in flight gets a bounded last look (4 s × 2 attempts):

- **No answer** (network, 5xx, our credentials): the run is skipped this tick. After 3 consecutive failed looks spanning at least 2 minutes, it is lost: failed and refunded with "The generation service lost this request.", and alerted.
- **Queued:** canceled at Higgsfield. It is failed and refunded with the timed-out message only when the cancel answers canceled. "Already started" makes it `in_progress`.
- **In progress,** or a status we do not know: watched until `RUN_HARD_CAP_MS`, 45 minutes after creation. The tile reads generating until then. At the cap the run is failed and refunded with the timed-out message, and the operator is alerted, since Higgsfield may still bill it.
- **Completed** (or `hfCompletedAt` set): never failed. It finishes through the normal completion path, on the platform URLs at once while its copy is retried.
- **`pending_submit`:** the look is a resubmit with the same key. Accepted: the rules above apply. Refused: failed and refunded with the platform's message, plus an alert, because the unclear first attempt may still exist. No answer: a failed look.
- `failGeneration` never fails a run with `hfCompletedAt`, so a completion racing a timeout or a cancel always wins.
- The timeout batch is walked least recently checked first, so long-running runs cannot starve newer ones.

**Copies (finding C).**

- Past the 5-minute grace period, or at the timeout, a run completes on the platform URLs (`copyPending`) before any copy is tried. A copy that outlives its function can no longer leave a run in progress.
- Every copy is bounded:
  - by the caller's deadline: the reconciler's 55 s lifetime, 270 s for the webhook's `after()` copy, 50 s for the rest, and never more than `COPY_MAX_MS` (270 s);
  - by a 30 s stall timeout: no bytes for that long, before the headers too, aborts the copy;
  - on R2, by a 10 s connection timeout and a 280 s request timeout with `throwOnRequestTimeout`, the copy's AbortSignal on the write, and 15 s on head and delete.
- `COPY_LEASE_MS` is 6 minutes, longer than the longest copy. Each lease carries a token, and only its holder releases it.

**Copy and purge queues (finding D).**

- Deleted runs are never copied. The copy step and the lease filter exclude `deletedAt`, and deleting a run unsets `copyPending`, `nextCopyAt` and `copyRetries` (`lib/studio/actions.ts` delete path, and the purge). A copy that lands after a delete removes its object again.
- Copies retry by `nextCopyAt`, sorted by it, with exponential backoff (1 minute doubling to 1 hour) after each failed round, for at most 48 rounds. They are given up at `expiresAt` (or at the cap): the remaining outputs get `unavailable: true`, which the status route omits, `copyGaveUpAt` is set, and the operator is alerted.
- Purges retry by `nextPurgeAt` with the same backoff, and alert after 10 failures.
- Indexes: the sparse `copy_queue {copyPending, nextCopyAt}` and `purge_queue {purgePending, nextPurgeAt}` replace `copy_pending` and `purge_pending`. A database initialized before keeps the two old indexes; they are unused and can be dropped.

**Minor findings.**

1. The 429 loop: see "Submit outcomes".
2. The reconciler's status and cancel calls use 4 s × 2 attempts. A call starts only while 10 s of the tick's lifetime are left (`RECONCILE.lifetimeMs` is 55 s, inside the route's 60 s `maxDuration`). A resubmit needs 17 s.
3. `refreshGeneration` finalizes with `copy: "defer"` and a 5 s × 2 status call, and the copy runs in `after()` (`lib/generations/defer.ts`). The action no longer holds Generate and Cancel behind it.
4. A status 404 ("not found or another account") fails a run as lost only after 3 looks spanning 3 minutes (`hfNotFound`); any answer clears the count. Five or more 404s in one tick raise an alert, since a key from another account answers 404 for all of our requests.
5. Copy sources:
   - redirects are followed by hand (at most 5), and every hop is checked;
   - https only, on a `COPY_SOURCE_HOSTS` host when that list is set (it is empty until a real key shows the CDN hosts, Phase 8);
   - in production every host must resolve to public addresses only: loopback, private, CGNAT, link-local (cloud metadata), multicast, reserved and documentation ranges are refused, in IPv4 and IPv6. Outside production the loopback mock still works;
   - the stored Content-Type is the one our extension stands for, from the allowlist and of the output's own kind. A source whose Content-Type is not media of that kind (an HTML error page answered with 200) is refused;
   - not covered: DNS rebinding between our lookup and fetch's own. Phase 8 can pin the resolved address or add an egress proxy.
6. A completed run without recognised media alerts with its request id, model path and the media field names (never values) before it is failed and refunded.
7. The browser poller treats a 401 like any other error: the watches stay, polling backs off to 30 s, and the watch settles once the session is back. Only the server decides terminal states. The `useRuns` return shape is unchanged.
8. An R2 source without Content-Length goes up as a multipart upload (`@aws-sdk/lib-storage` 3.1156.0, matching the installed `@aws-sdk/client-s3`; 8 MB parts, 2 at a time) instead of a buffer of up to 256 MB.

**Double submits (the E2E fix).** `lib/studio/submit-gate.ts` allows one submit at a time per tab: a press while one is being sent is ignored. `useRuns` exposes `submitting` (a backward-compatible addition), which disables Generate.

**Tooling.** `scripts/check-client-bundle.mjs` scans `{NEXT_DIST_DIR or .next}/static`, so parallel local builds check their own output.

**New configuration** (`lib/generations/config.ts`):

| Name | Value |
| - | - |
| `RUN_HARD_CAP_MS` | 45 minutes after creation |
| `RECONCILE.lostAfterFailedLooks` / `lostAfterFailedLooksMs` | 3 looks / 2 minutes |
| `RECONCILE.lifetimeMs` / `call` / `callReserveMs` | 55 s / 4 s × 2 attempts / 10 s |
| `LOST_AFTER_NOT_FOUND` / `NOT_FOUND_ALERT_THRESHOLD` | 3 looks over 3 minutes / 5 per tick |
| `COPY_MAX_MS` / `COPY_DEFAULT_BUDGET_MS` / `COPY_MIN_MS` / `COPY_STALL_MS` | 270 s / 50 s / 5 s / 30 s |
| `COPY_LEASE_MS` | 6 minutes (was 3) |
| `COPY_RETRY` / `PURGE_RETRY` | 1 minute doubling to 1 hour; copies at most 48 rounds; purges alert after 10 |
| `COPY_SOURCE_HOSTS` | empty (any public host) |

**New generation fields:** `submission.nextAttemptAt`, `hfNotFound`, `lookFailures`, `nextCopyAt`, `copyRetries`, `copyGaveUpAt`, `copyLeaseToken`, `nextPurgeAt`, `purgeAttempts`, and `outputs[].unavailable`.

**Follow-up (Phase 6 UI):** the history list still shows a given-up output's expired platform URL. It should render `unavailable` outputs as expired.

- **Status:** Decided.

### 13.27 Phase 6a site shell

**Date:** 2026-10-25. **Refines:** 6.1, 6.2, 6.12, 6.13 and 13.8.

- **Route groups:**
  - `app/(marketing)` hosts `/` (Explore), `/pricing` and `/legal/*`. It has the 52px marketing header, normal document scroll and the footer.
  - `app/(app)` hosts the generators, `/effects`, `/community`, `/g/[id]`, `/assets`, `/projects/[id]`, `/account` and `/admin`. It has the compact header (36px at ≥768, 48px below), a viewport-high scroll container and no footer.
  - `/login` keeps its own shell.
  - The root layout mounts `ConsentProvider` and `AuthGateProvider` once for the whole app. The viewer passed to it holds only id, email and role.
  - The contract is documented in AGENTS.md "Routes".
- **Navigation:**
  - The Image and Video items are links that also open a mega-menu, as on the live site.
  - The mega-menu's Features column lists only what we ship: Create, Edit, Motion control and Effects.
  - The Models column shows up to 10 catalog entries (TOP/NEW first), then an "All N models" link.
  - Below 768px the navigation is a sheet (13.8).
- **Accent budget:** cerulean is used for the header Sign up/Upgrade, the hero's primary CTA, the active nav item and the NEW badges.
  - The footer is a dark panel, not an accent fill.
  - The Explore sign-up block uses a white CTA.
- **Cookie consent:**
  - Categories are Necessary (locked), Analytics and Marketing. Reject is listed first and has the same weight as Accept.
  - The choice is stored in the first-party cookie `artifix_consent` for 12 months, SameSite=Lax.
  - `hasConsent()` gates any future analytics. None loads today.
  - On mobile, the card reserves `--consent-inset` so it never covers a sticky Generate bar.
- **Promo bar:** configured in `lib/site/promo.ts`, null by default, and dismissible per browser.
- **Server reads degrade gracefully:** the viewer, balance and strips run under timeouts. On failure the page renders signed-out, without the credit pill, or without the strip. Credits are read per request and never stored in the session.
- **Explore art:** until Phase 7 generates real media, Explore uses our own CSS/SVG placeholder art, kept in `components/site/explore/art.tsx`.
- **Status:** Decided.

### 13.28 Phase 5: credits, pricing and Stripe

**Date:** 2026-10-25. **Refines:** 7.6, 13.13, 13.14, 13.15, 13.22 (`PRODUCTION_FEATURES`) and 13.25 (the price seam and the caps). Built and verified offline: no Stripe keys and no real Higgsfield key exist yet.

**Prices (13.13).**

- `lib/billing/price.ts` is pure and client-safe: `priceFor(model, settings, media, rules, { inputMode?, workflowId? })` returns `{ credits, usd, basis, workflowId, missingDurations }` or null (no price: unavailable). `credits = ceil(usd × markup / creditUsd)`, rounded at 6 decimals first so `0.72 × 150` stays 108. The markup and credit value travel with the rules; nothing reads the env.
- `model_pricing` keeps one document per catalog entry, with a rule per workflow (`workflows`, keyed by workflow id; each workflow is one REST path). Schema additions: `per_source_second` takes `sourceRoles`, `maxSourceSeconds` and `minSourceSeconds`; `seedance_tokens` takes `pixels`, `inputRoles` and `outputFromSource`; documents take `notes`, `overriddenAt` and `overriddenBy`.
- **Seed** (`pnpm db:seed:pricing`, `lib/billing/pricing-seed.ts`) from the snapshot's sale column, for every entry. The snapshot lists sample configurations, so one rule fills the gaps: **never price below a sample.** A setting value with its own sample uses it (several samples at one value, which differ in something unnamed such as sound, take the highest); a value between or below samples takes the next sample above; a value above every sample is not sold. Specifics:
  - Seedance 2.5 uses the documented token formula; its rate per 1k tokens is the sale sample per second over its 16:9 tokens per second (480p/720p 0.01498829, 1080p 0.01638066; reference, edit and extend 0.01798595 / 0.01965638). Edit bills input plus an equal output.
  - Seedance 2.0 at 720p and 1080p scales the 480p sample by pixel area, an upper bound (the 4k sample is far below that line).
  - Genjutsu Restyle, missing from the list, uses the docs' list prices (0.318 / 0.681 / 1.632 per source second). Genjutsu and motion control bill per source second, rounded up after the 30 s trim; Kling O3 and Omni edits per source second too.
  - Not sold until priced: Kling O3 quality 4k (no 4k sample), and Z-Image Turbo with prompt extend on (the docs name a higher tier the list omits).
  - **Hidden:** Soul Cinema (`higgsfield-ai/soul/cinema` has no price anywhere), seeded `enabled: false`.
  - Upper bounds worth calibrating with `/estimate` once a key exists: Marketing Studio (every combination but 1k/low prices at the 4k/max sample), Grok Image 2.0, Kling ranges (3.0 std image-to-video and pro, O3 and Omni first-last-frame and references), Seedance 2.0 720p/1080p, Grok Video 720p, PixVerse below 1080p.
  - Idempotent: unchanged documents are left alone and an owner override (`overriddenAt`) is never overwritten.
- **Video lengths:** the per-source-second and token rules need the attached videos' lengths. A pure MP4 `mvhd` parser (`mp4-duration.ts`) reads them with small range requests from our storage the first time a price needs them and stores `uploads.durationSec`; outputs use their recorded `durationSec`. The probe runs at submit, not in `recordUpload` (lib/studio is shared). A billed video whose length cannot be read refuses the submit. The browser reads lengths from the video's metadata.
- **The browser** prices with the same function over `GET /api/pricing` (public, cached a minute). The submit may carry `expectedCost`, the price shown; a higher server price is refused with `PRICE_CHANGED`, so we never charge more than shown, and the client's number never lowers the charge.

**Submit (brief §7).** The order is: catalog → owned media → rate limit → price → `expectedCost` check → balance pre-check (`INSUFFICIENT_CREDITS` before any platform call, the estimate included) → re-hosting → the `/estimate` guard on the exact body (4 s, 1 attempt; more than 2% over: `PRICE_CHANGED` and an operator alert; an error: our price stands) → one transaction (user lock, plan cap, insert, debit).

- **Error codes:** a failed `ActionResult` may carry `code` (`INSUFFICIENT_CREDITS`, `PRICE_CHANGED`, `PRICE_UNAVAILABLE`, `BILLING_NOT_CONFIGURED`) and numeric `details` (`cost`, `balance`, `needed`); `UserError` takes them, and `unwrap` throws an `ActionError` with them. Backward compatible.
- **Debits** take plan credits first, then pack credits (`CREDIT_POLICY.spendSubscriptionFirst`). When neither bucket covers the cost alone, one logical debit writes one entry per bucket in the same transaction: the first with `refId = generationId`, the second with `refId = generationId:{bucket}`. Each refund mirrors one debit entry, so credits return to their bucket exactly once.
- **Caps per plan** (`lib/billing/plans.ts`): Free 1 per surface, Starter image 4 / video 2 / audio 2, Plus 8 / 6 / 4, Ultra 12 / 8 / 6. The test harness's users are now Starter, whose caps equal the old defaults.
- Every run records `listCost` and `listUsd` next to `cost` (what was charged).

**Admins generate without credits** (owner requirement, relayed by the lead).

- `role: "admin"` comes from `ADMIN_EMAILS` (new, optional, comma-separated, case-insensitive), applied at account creation and at every sign-in (`events.signIn`); an email removed from the list is demoted at its next sign-in. `pnpm admin:grant <email>` makes a manual admin (`adminSource: "manual"`) that the list never demotes; `--revoke` undoes it.
- An admin's submit is still priced (`listCost`, `listUsd`), with `cost: 0` and `chargeWaived: "admin"`: no balance check, no ledger debit, no `/estimate` guard (nothing is charged), and refunds are no-ops. Rate limits stay on; the caps are Ultra's.
- **Unlimited applies only to role admin.** Every admin run is still billed to the Higgsfield account. 7.6, no "unlimited" offers, still holds for every customer plan.
- The viewer gains `isAdmin`, and the browser price can say "Free (admin)".

**Plans and packs (13.14); every amount is provisional.** One place to change them: `lib/billing/plans.ts`.

| Plan | Monthly | Annual (per month) | Credits / month | Runs at once (image / video) | Packs: $1 = |
| - | - | - | - | - | - |
| Free | $0 | – | the sign-up bonus only (`SIGNUP_BONUS_CREDITS`, 0 today; the page promises none while it is 0) | 1 / 1 | 100 |
| Starter | $10 | $96 ($8) | 1,000 | 4 / 2 | 100 |
| Plus (Most popular) | $30 | $288 ($24) | 3,090 | 8 / 6 | 102 |
| Ultra (Best value) | $75 | $720 ($60) | 7,950 | 12 / 8 | 105 |

Packs: small $10, medium $25, large $50, one-time, never expiring.

- **Derivation.** At markup 1.5, a credit costs us $0.00667 and retails at $0.01. Annual is 20% off twelve months of the same credits, which caps how far monthly plans can go below retail: the worst case, Ultra billed annually at full use, keeps 11.7% gross margin before Stripe fees (Plus 13.9%, Starter 16.7%), and unused plan credits that reset add to it. Higher plans get more credits per dollar (100, 103, 106 monthly), and a pack never beats its plan's own subscription rate.
- What the credits buy at today's prices: Z-Image Turbo image 3, Kling 3.0 5 s 32, Seedance 2.5 720p 5 s 243. A deeper plan discount needs a higher markup, which the owner sets.
- **Annual billing grants the year's credits up front** (12 × the monthly allowance) on the yearly invoice: the brief's reset-on-paid-invoice, with an invoice once a year (`CREDIT_POLICY.annualAllowanceUpfront`).
- **Config flags** (`CREDIT_POLICY`): `resetSubscriptionOnInvoice` (true; false adds the allowance as a `subscription_grant`), `spendSubscriptionFirst` (true), `topupExpires` (false), `clearSubscriptionOnEnd` (true), `annualAllowanceUpfront` (true).
- `SIGNUP_BONUS_CREDITS` stays 0 until the owner picks it; 50 would cover a few images.

**Stripe (brief §8).**

- `stripe@23.0.1`, pinned to its own API version (`2026-09-30.endive`). The client is lazy, server-only and uses the global fetch per request. Without `STRIPE_SECRET_KEY` every action answers "Billing isn't configured yet" with `BILLING_NOT_CONFIGURED`, and the pages show "Coming soon".
- **Checkout** redirects to Stripe's hosted page, so `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` is now optional. `PRODUCTION_FEATURES` adds `stripe`: the secret key, the webhook secret and the nine price ids.
- `startCheckout` creates the customer lazily (`metadata.userId`, idempotency key `customer-{userId}`) and checks that the Stripe price matches `plans.ts` (amount, USD, interval; cached ten minutes); a mismatch is refused and alerted. Sessions carry `client_reference_id`, our metadata (for packs, the credits for the buyer's plan at purchase time) and success/cancel URLs to `/account/billing`. A plan checkout by someone who already has a live subscription returns a Customer Portal URL instead.
- Signed out, a CTA opens sign-up and keeps the choice in the URL (`?checkout=plan:plus:annual`). After the magic link, the page continues to checkout.
- Checkout and Portal: 10 sessions a minute per user.

**Webhook (`/api/webhooks/stripe`, Node runtime).**

- The raw body is checked with `constructEvent` (400 on a bad or missing signature). Then insert-first dedupe: `stripe_events` gains `status` (processing, processed, failed), `receivedAt`, `attempts` and `error`. A processed event answers 200 as a duplicate. One still processing answers 409, so Stripe retries. A failed or stale one (2 minutes) is processed again; the ledger keys make that safe.
- Handled events:
  - `checkout.session.completed` and `async_payment_succeeded` (paid payment sessions with our metadata): pack credits (`topup_purchase`, refId = session id, with the PaymentIntent), then the "Credits added" email after the response.
  - `invoice.paid` for `subscription_create`, `subscription_cycle` and a paid `subscription_update` (an upgrade): the plan bucket is reset to the allowance with one `subscription_reset` entry (refId = invoice id) whose delta may be negative; plan, `planRenewsAt` and `users.subscription` are set. `users.subscriptionResetRef` makes a zero-change reset idempotent too.
  - `customer.subscription.created`, `.updated` and `.deleted`: the plan syncs. Events older than the last one applied (`subscription.eventAt`) and events about a subscription the account replaced are ignored. At the end of a subscription the account drops to Free, and its plan credits go to 0 (`refType: stripe_subscription`). They last until the period ends.
  - `charge.refunded`: the refunded share of a pack's credits is clawed back (`stripe_refund`), never below 0. The account is flagged (`users.billingReview` with the uncovered shortfall) for the admin page; a refunded subscription payment is only flagged.
- Events that can never apply (an unknown account, a price we do not sell) are stored, alerted and answered 200. Our own failures answer 500 for a retry.
- **Admin hook:** `adjustCredits({ userId, delta, bucket, note, adminId, refId })` writes `admin_adjust`, idempotent by `refId`; `pnpm db:grant-credits` uses it.

**UI.**

- `/pricing`: Monthly/Annual (annual by default, "20% OFF", per-month price, yearly total and savings), four plan cards with Most popular / Best value, the accent CTA on Plus only, "Your plan" and Manage links, "≈ N" lines priced live, the comparison (table at ≥768px, stacked cards below), packs with the "$1 = N" table and the FAQ.
- `/account`: profile, balance by bucket, plan, recent activity.
- `/account/billing`: notices, portal, packs, paginated credit history in plain words.
- `components/billing/upgrade-modal.tsx`: `UpgradeModal({ open, onOpenChange, needed?, cost? })`.
- Generator hooks to wire: `lib/billing/use-pricing.ts` (`useGenerationPrice`, `useModelPriceFrom`, `useUnpricedModelIds`, `refreshPricingRules`). Phase 6 wires them into the generator.

**Open:**

- The owner confirms the amounts, `CREDIT_MARKUP` and `SIGNUP_BONUS_CREDITS`.
- The Stripe test-mode run needs keys; the dashboard steps are in the README.
- Calibrate the upper-bound prices with `/estimate`.
- Phase 6 wires the generator, and the admin page lists `billingReview` flags.

- **Status:** Decided; the amounts are provisional.

### 13.29 Integration: billing ↔ generator

**Date:** 2026-10-25. **Refines:** 6.10, 6.16, 13.7, 13.26 (the tile follow-up) and 13.28 ("Phase 6 wires the generator"). Also records decisions the generator and effects/community agents made without an entry.

**Prices in the generator.**

- `components/generator/pricing.ts` is now a thin layer over `lib/billing/use-pricing.ts`: `useGenerationCost(entry, settings, media, { inputMode, isAdmin })` returns the `useGenerationPrice` state, and `useModelPriceFrom(id)` its `credits`. `isAdmin` is `viewer.role === "admin"` (the client `Viewer` already carries `role`).
- Generate reads "Generate ✦ 60", "Generate ✦ from 96" while a video length loads, "Generate Free (admin)" without the ✦, and no number while the rules load (`priceText`). A configuration without a price disables Generate with "This model isn't available right now. Pick another model or setting." (checked before the input reasons). The cost stays hidden while Generate is disabled (6.10).
- The picker hides catalog models without an enabled price (`useUnpricedModelIds` now also covers models with no pricing document) and shows "from ✦N" on the rest. While the rules load, nothing is hidden; a hidden model that is already selected stays, with Generate disabled.
- **Multi-shot:** a Kling 3.0 / O3 run with Multi-shot on and a non-empty shot list is priced on the sum of the shot durations (`withShotSeconds` in `price.ts`, server and browser alike), as Higgsfield bills it.

**Submit.**

- `useRuns().submit(plane, projectId | { projectId?, expectedCost?, presetId? })`: the string form still works. The generator sends `expectedCost` only for an exact price: not for a "from" price, not for admins, not without a price.
- Failures keep the `ActionError`'s `code` and `details`: `useRuns` exposes `lastErrorCode`, `lastErrorDetails` and `lastError` (backward-compatible additions; `error` is unchanged). The layout opens `UpgradeModal` on `INSUFFICIENT_CREDITS` (with `needed` and `cost`) and calls `refreshPricingRules()` on `PRICE_CHANGED`; the error line shows the message in both cases. `isInsufficientCredits` (by message) stays only as a fallback.
- **`presetId`:** `submitGeneration` takes the effect's slug. The server keeps it only when `getActivePreset` finds it and its `modelId` is the submitted model; anything else is ignored, not refused. It is stored as `generations.presetId`. The generator sends the active effect or a recreated run's effect.

**History and tiles.**

- `useRuns({ surface })` passes the surface to `listGenerations` (and to every page after the first), so a generator page loads only its own runs. The media picker still offers generations from every surface (an image is a video's start frame): the layout loads one page of all surfaces (60) for it, besides this surface's history.
- `RunRecord.phase` (and the status item's `phase`): "sending" for `pending_submit`, "finishing" for a run Higgsfield finished whose outputs are still being copied (`hfCompletedAt` while not terminal). Tiles say "Sending…" and "Finishing up…"; otherwise the elapsed timer. `watchGeneration(id, onProgress?)` reports non-terminal answers; the record re-renders only when the phase changes.

**Leftovers closed.**

- `/favicon.ico` is a rewrite to `/icon.svg`; `/library` and `/history` redirect (308) to `/assets` (6.16), both in `next.config.ts`.
- Removed as unused: `components/studio/studio-prompt-box.tsx` (with `headlineSetting`), `hero-composition.tsx`, `template-picker.tsx`, `generation/stores/active.ts` and `public/presets/placeholder-4.svg`. Placeholders 1–3 stay: the sign-in showcase uses them until Phase 7 media.
- `docs/template-provenance.md` regenerated against `_reference/app-templates` (line endings ignored); it adds a "replaced" status for `proxy.ts`.

**Live check** (mock Higgsfield, database `artifix-integration`): a 0-credit user saw "Generate ✦ 3" on Z-Image Turbo and got the upgrade modal ("needs 3 more credits"); after `pnpm db:grant-credits` (100) the run debited 3 (one `generation` entry, balance 97); an `ADMIN_EMAILS` account saw "Free (admin)" on the Minimal Flat Lay effect and generated with `cost: 0`, `listCost: 3`, `chargeWaived: "admin"`, no ledger entry and `presetId: "minimal-flat-lay"`. Screens: `docs/screens/artifix/integration-upgrade-modal-1440.png`, `integration-admin-free-1440.png`.

**Generator decisions (13.7 implementation).**

- Structured settings (shot lists, palettes, colours) are stored as JSON strings in the settings store and on runs (`generation/catalog/structured.ts`), so every setting stays a scalar; the mappers decode them for the body. A setting can declare `dependsOn: { key, value }` and exists only while that holds (Kling's shot list needs Multi-shot on); an unmet dependency is never required and never sent.
- Input modes are explicit sub-tabs (Frames / References / Extend Video) when a tab has two or more. The panel sends the chosen one; before a choice, the one the attachments imply, else the first.
- The inline settings row shows duration, aspect ratio and a resolution-like select (resolution, quality or tier), in that order, when the workflow has them; everything else is behind More.
- In-house (Higgsfield) models are grouped as "Studio" in the picker: the provider's name is never shown (brief §1d).
- The tile hover rail depends on the tile's state: nothing while generating; Reuse and Delete when failed; Download, Reuse, Animate (images), Publish/Unpublish, Add to project and Delete when ready, the signed-in ones only when signed in.
- Below 768px the panel stacks above the feed and Generate is a fixed bottom bar (above the cookie card's `--consent-inset`), with room reserved at the end of the page.
- Recraft palettes stop at 5 colours: the schema sets no size, and 5 is our cap.

**Effects and community decisions.**

- Effects live in a `presets` collection (slug, title, surface, model, prompt template with a subject hint, settings, input mode and inputs, cover, category, order, active), seeded by `pnpm db:seed:presets` and validated against the catalog; an effect whose model or settings no longer validate is not shown.
- An effect has a detail page (`/effects/[slug]`) with a "Use effect" link to its generator (`?preset=`).
- Public feeds (Community, effect examples) use our own justified rows, not the template's feed component, so they can show anonymous authors and open the share page.
- Publishing needs every output copied to our storage (not pending, none given up), and no audio in v1 (the feed has no audio tile).
- Authors are anonymized: a stable `creator-xxxxxx` handle and an initial, never an email or a name.
- The asset library filters on the server (surface and project, page by page), not in the browser.
- Recreate works by generation id: a published run, or one of the viewer's own. Its attached media come along only for the owner; others get the prompt and settings.

**Open:** the "How it works" illustration on `/image` still names Soul Cinema, which pricing hides; the header shows Upgrade and a 0 credit pill to admins.

- **Status:** Decided.

### 13.30 Affiliates and payouts

**Date:** 2026-10-25. **Refines:** 13.28 (checkout and webhook; `PRODUCTION_FEATURES` is unchanged). Owner requirement, relayed by the lead. Built and verified offline: no Stripe, PayPal, Wise or Xendit keys exist yet.

**Terms.**

- An admin creates a code and assigns it to a user.
- A buyer using the code gets 10% off. The code's affiliate earns 10% of the net paid.
- Both apply to every payment (plans and packs) for 12 months after the buyer's first payment, then stop.
- The terms are stored per code (`discountPercent`, `commissionPercent`, `windowMonths`), so a later change applies to new codes only.
- **Margin warning.** A referred sale gives up 19% of list: 10% off, then 10% of the rest. At the provisional prices (13.28), every annual plan at full use has less gross margin than that (Ultra 11.7%, Plus 13.9%, Starter 16.7%), so those sales lose money. Monthly plans stay positive. Before launch the owner should raise `CREDIT_MARKUP`, exclude annual plans or lower the terms.

**Codes (`affiliate_codes`).**

- **Format:** 4–24 characters of A–Z, 0–9 and `-`. Codes are stored upper-case under a unique index, so they are unique case-insensitively.
- **Fields:** `active`, optional `maxRedemptions`, `redemptions` (customers attributed) and `createdBy`.
- **Stripe coupons:** one shared coupon per discount and duration, created on first use with our own id: `artifix-aff-10-12m` (`percent_off` 10, `duration: "repeating"`, `duration_in_months` 12).
- **Stripe promotion codes:** one per affiliate code, with the code's id as the idempotency key.
  - Its customer-facing string is random (`ALICE10X…`). Only our checkout can apply it, and our checkout checks self-referral. Nobody can type it into Stripe's page.
- **Sync:** without Stripe, or after a failure, the code is `stripeSync: "pending"` or `"failed"`. The cron and an admin button retry the sync.
- **Deactivating** a code stops new attributions and deactivates its promotion code. Customers already attributed keep their window.
- **Reassigning** a code moves future attributions only.

**Attribution.**

- **Entering a code:** "Have a code?" on `/pricing` and `/account/billing`, or the share link `/pricing?ref=CODE`.
  - Applying checks the code on the server and keeps it for 30 days in a first-party httpOnly cookie (`artifix_ref`), so it survives sign-up.
  - The bar is hidden while checkout is unavailable.
  - A signed-in buyer's own code is refused; checkout ignores a stale one.
- **Checkout:** `startCheckout` reads the cookie.
  - A customer with an open referral window gets a coupon for the whole months left: `artifix-aff-10-4m` for a subscription, `-1m` for a pack.
  - A customer without a referral gets the applied code's promotion code.
  - With a discount, `allow_promotion_codes` is off so codes never stack. Without one it stays on, as before.
  - The code goes in the session, subscription and PaymentIntent metadata (`affiliateCode`).
  - An unsynced code is synced on the spot. If that fails, checkout is refused with a clear message rather than silently charging the full price.
- **Webhook records:** every paid invoice for one of our plan prices, and every paid pack, is stored in `billing_payments`: gross, discount, tax, paid, net (paid − tax) and refunded.
- **Referral:** the first payment that carries a code creates `affiliate_referrals`, in one transaction with the code's `redemptions` counter (respecting `maxRedemptions`).
  - Fields: customerUserId (unique), code, affiliateUserId, the terms, firstPaidAt and windowEndsAt.
  - windowEndsAt = firstPaidAt + 12 calendar months (UTC, clamped to the month's end).
  - One referral per customer for life: a later code never overrides it.
- **Renewals** keep the discount through the subscription's repeating coupon, which ends with the window.

**Commissions (`affiliate_earnings`).** Amounts are append-only and unique on `{source, sourceId}` (the Stripe invoice or session id), so redeliveries change nothing.

- **On a paid invoice or pack inside the window:** `floor(net × 10%)`. Net is the amount paid after the discount, excluding tax; tax is pro-rated when less than the total was paid.
  - The entry starts `pending`, with `availableAt = paidAt + AFFILIATE_HOLD_DAYS` (14).
  - Payments at or after `windowEndsAt` earn nothing.
  - Non-USD payments are skipped and alerted.
- **Release:** the cron moves due entries to `available`. It is `GET /api/cron/affiliates`, authorized by `CRON_SECRET`, every 15 minutes in `vercel.json`.
- **`charge.refunded`:**
  - The payment is found by PaymentIntent: from the invoice payload's `payments`, the session's `payment_intent`, or Stripe's InvoicePayments list.
  - `refundedCents` follows `amount_refunded`.
  - A negative `reversal` takes back the refunded share, idempotent on `charge:amount_refunded`.
  - A reversal of a pending commission is released with it. A reversal of an available or withdrawn commission counts at once, so the balance can go negative; later earnings net it out.
- **Paid** is tracked on withdrawals, not per entry. Balance = available entries − withdrawals in flight − withdrawals paid. The dashboard shows on hold, available, being paid and paid out.

**Payouts (`payout_methods`, `payout_requests`).**

- **Providers:** `PayoutProvider` (`lib/payouts/types.ts`) has `onboard`, an optional `refresh`, `createPayout` and `getStatus`.
  - Adapters: Stripe Connect, PayPal, Wise, GCash (Xendit), and a mock that is never offered in production.
  - A method is offered only when its provider is configured.
  - Adding a method takes one provider file and one registry entry.
- **What we store:** providers hold card and bank numbers. We store the provider's reference and a label (last 4 or masked email).
  - Where every payout needs a value (PayPal email, GCash number and name), it is sealed with AES-256-GCM, keyed by `PAYOUT_SEAL_SECRET` or else `AUTH_SECRET`.
- **Requesting:** the minimum is `AFFILIATE_MIN_WITHDRAWAL_USD` (20), and one withdrawal can be open at a time.
  - The request is checked against the balance in a transaction that locks the affiliate (`affiliate_accounts`), and starts `pending_review`.
- **Approval:** an admin approves in `/admin/payouts`, and the payout is sent at once: `approved → processing → paid | failed`.
  - Approval is refused if a refund has since taken the balance below zero.
  - A decline, or the affiliate's own cancel, makes it `canceled`.
  - Failed and canceled requests return the funds.
- **Idempotency:** each request has one key (`payout-{id}`), used on every provider call and retry.
  - A call that never got an answer stays `processing`, and the cron resends it. After 5 attempts it fails.
- **Status** comes from polling (the cron, or "Check status"). Xendit also sends a token-checked callback, which re-reads the status from the API.

**Provider status (needs verification with real test keys).**

- **Stripe Connect:** Express accounts (`capabilities.transfers`), Account Links onboarding, Express login links, and Transfers with an idempotency key.
  - Checked against the pinned SDK's types only.
  - Not handled yet: affiliates outside the platform's country need the recipient service agreement and a supported country.
- **PayPal Payouts v1:** the endpoints, `PayPal-Request-Id` and `sender_batch_id` are confirmed in the official reference.
  - The item `transaction_status` list is from memory (the reference shows only SUCCESS), so the failure mapping needs a sandbox check.
- **Wise:** confirmed: create transfer (`targetAccount`, `quoteUuid`, `customerTransactionId`), balance funding (`{type: "BALANCE"}`) and the status list.
  - The docs now show versioned `/2026Q4/...` paths; we use the classic `/v1` and `/v3` paths.
  - The "email" recipient type (Wise collects the bank details) is not in the current docs.
  - Needs a sandbox run before it is enabled.
- **Xendit GCash:** confirmed from the docs: v2 `/v2/payouts` with `channel_code: "PH_GCASH"`, `channel_properties` and `Idempotency-key`.
  - Xendit now documents a v3 Payouts API with a different body.
  - The callback payload and `x-callback-token` follow Xendit's usual scheme; verify both.
  - GCash is paid in PHP at `XENDIT_USD_PHP_RATE`, in whole pesos rounded down.
  - PayMongo is not implemented.

**Revenue (`/admin/revenue`).**

- **Shows:** monthly totals from `billing_payments` (gross, discounts, refunds, net), commissions accrued and paid, platform net, commission owed now, and links into the Stripe dashboard (test or live, by the key).
  - Refunds are counted ex tax, in the month of the payment they refund.
  - Platform net = net − refunds − commissions accrued.
- **No second wallet:** platform revenue stays in Stripe and pays out to the owner's bank.
- Payments from before this release are not in the table.

**Schema additions.**

- **Collections:** `affiliate_codes`, `affiliate_referrals`, `affiliate_earnings`, `affiliate_accounts`, `billing_payments`, `payout_methods` and `payout_requests`, with their indexes (`pnpm db:init`).
- **Env:** all optional, none in `PRODUCTION_FEATURES`.
  - Affiliates: `AFFILIATE_HOLD_DAYS`, `AFFILIATE_MIN_WITHDRAWAL_USD`, `PAYOUT_SEAL_SECRET`.
  - Providers: `STRIPE_CONNECT_ENABLED`; `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_ENV`; `WISE_API_TOKEN`, `WISE_PROFILE_ID`, `WISE_ENV`; `XENDIT_SECRET_KEY`, `XENDIT_USD_PHP_RATE`, `XENDIT_CALLBACK_TOKEN`.
  - Provider groups `stripe_connect`, `paypal`, `wise` and `xendit` live in `PAYOUT_FEATURES`, apart from `FEATURES`, so they never block or warn at boot; `lib/payouts/config.ts` reads them.

**Open:**

- The owner confirms the terms against the margins above.
- Provider accounts and keys, then a verification run per provider.
- `?ref=` is captured on `/pricing` and `/account/billing` only. A site-wide capture would go in `proxy.ts`.

- **Status:** Decided; the provider adapters need verification before they are enabled.

### 13.32 Studios

**Context.** The owner wants Higgsfield's in-house studios present under our own names. None of them is an API product: Katana (model-catalog U35) and the web-app studios (N1–N15) have no REST endpoint, so a studio can only be a workflow page over models the catalog already ships. Public pages read on 2026-10-25 (signed out, cookies declined): Katana "recreates an edit with your content" (reference video + your characters + optional instructions; presets grouped as personalized edits, style transfer and motion transfer; the generate step runs in their agent); Content Factory makes faceless short-video series inside their agent; AI Influencer designs a character, then animates it with motion presets; Cinema Studio is the camera/lens/look director; Marketing Studio and Ads Studio make product and ad creative; Photodump is "different scenes, same star"; Fashion Factory combines a product with a consistent character in templated shoots.

**Decision.** Five studios at `/studios/<slug>` plus a `/studios` index, a "Studios" top-nav item (between Effects and Community; footer Product column follows `NAV_ITEMS`):

| Studio | Job | Catalog models |
| --- | --- | --- |
| Shot Director (`shot-director`) | One directed shot with every documented camera, lens, aperture, movement, light, palette, genre, era and pacing value (five recipes of ours), or a 1–6 shot sequence | `cinema-studio-4`; `kling-3` with Multi-shot |
| Ad Lab (`ad-lab`) | Brief → 1–8 ad concepts; product shoot from product photos (+ an optional person) in our shot styles or a platform preset | `ads-studio`; `marketing-studio-image` (References or Preset mode) |
| Persona Builder (`persona-builder`) | Character sheet → the character in up to 4 scenes → the character performing a motion clip | `ai-influencer`; `soul-2-image-to-image`; `kling-3-motion-control` |
| Photo Roll (`photo-roll`) | One subject in up to 8 scenes with one style, one seed and one format | `soul-2-image-to-image`, `soul-2`, `z-image-turbo` |
| Recast (`recast`) | Remake an edit with your own cast: motion transfer, one-element swap, restyle with a style preset, or one character moved like the clip | `genjutsu` (three modes); `kling-3-motion-control` |

- Recast is our Katana equivalent: Katana's three preset groups map onto Genjutsu's three documented modes. It runs one clip per press; Katana's agent-driven multi-variation flow is not reproduced. Fashion Factory's job is Ad Lab's product shoot with a person (Marketing Studio's Preset mode takes product first, person second).
- Pure logic in `lib/studios/` (one file per studio, `registry.ts`, `plane.ts`, `fields.ts`): a form builds ordinary `GenerationPlane`s, validated by `resolvePlane` (the server's own check) before Generate is enabled; the settings sent are the parsed ones. Every option is read from the catalog (values and labels), never typed in a studio. No studio names an endpoint path.
- Generate goes through `useRuns().submit` → `submitGeneration` (auth-gated with `useAuthGate().requireAuth`), so runs are priced, debited and stored like the generator's and land in the library. Multi-scene studios send one generation per scene, back to back; when one is refused while an earlier run of the batch is in flight (the plan's concurrency), it is retried once after that run finishes. The price is `useGenerationPrice` for the first plane times the run count; `expectedCost` is sent only for an exact price; `INSUFFICIENT_CREDITS` opens `UpgradeModal` and `PRICE_CHANGED` reloads the rules, scoped to the button that sent the batch. Cards and heroes show "from ✦N" from `usePricingRules` + `fromPrice`.
- Inputs use `AssetLibraryModal` (uploads plus this page's results); results are `GenerationTile`s of the studio's models' newest runs (Persona adds "Shoot this character" and "Make this one move"). Platform lists (Soul 2.0 styles, Genjutsu style presets, Marketing Studio presets) come through `/api/lookups` via `useLookups`.
- Copy, names and SVG art are ours (Phase 7 replaces the art with generated media); the hero lists the catalog models that power each studio, each linking to its generator. `tests/studios-logic.test.mjs` checks every builder's planes against the docs/console schemas (ajv harness), the recipes' values, the copy and the routes; `tests/site-nav.test.mjs` now expects eight nav items.

**Not built (no honest way with the catalog):** Content Factory and Faceless Studio (scripted multi-episode series with narration: an agent workflow, and no voice model ships); Shorts Studio (cutting long footage into shorts: no editing endpoint); Lipsync Studio (no lip-sync model in the catalog); 3D Jutsu (no 3D model); Explainer, Click to Ad, Supercomputer and the CLI/agent pipelines (N5–N7, N10: agent orchestration or text reports); Draw to Video / Draw to Edit, Reframe, Relight, Change Color Palette, Upscale and Mixed Media (no documented endpoints, N3, N8); Canvas (N11). Katana's own multi-variation agent flow likewise stays out (Recast covers the single-clip job).

- **Status:** Decided.

### 13.31 Pricing 30% under Higgsfield; mature content permission

**Date:** 2026-10-25. **Refines:** 13.13, 13.28 (prices), 13.29 (the open items), 6.14 (publishing). Owner decisions, relayed by the lead.

**Prices: 30% under Higgsfield, never at a loss.**

- **Formula:** `credits = max(target, floor)`.
  - `target = ceil(0.7 × hfUsd / CREDIT_USD_VALUE)`, where `hfUsd` is Higgsfield's consumer price for the same model and configuration.
  - `floor = ceil(apiUsd × (1 + minMargin) / worstNetUsdPerCredit)`.
  - A configuration with no consumer reference uses `ceil(apiUsd × CREDIT_MARKUP / CREDIT_USD_VALUE)` instead of the target; the floor still applies, and today it is always higher.
  - `CREDIT_USD_VALUE` stays $0.01, the list value of a credit.
- **The policy constants** are in one file, `lib/billing/pricing-policy.ts`:
  - target share 0.7;
  - affiliate discount 10%;
  - affiliate commission 10%;
  - card fees 3.5%;
  - minimum margin 5%.
- **The worst net per credit** is the cheapest credit we sell, computed from `plans.ts`. Today that is Ultra annual: $720 for 95,400 credits, $0.0075472 each.
  - It is reduced by the affiliate discount, then the commission and the fees: × 0.9 × (1 − 0.10 − 0.035) = $0.0058755.
  - So the floor is **178.71 credits per API dollar**. It travels with the rules as `floorCreditsPerUsd`, rounded up, next to `targetShare`.
- **Reference prices:** `docs/research/higgsfield-consumer-prices.json`, built from the site captures:
  - the per-model credit table on higgsfield.ai/pricing, recaptured read-only with both View More lists expanded (`docs/screens/pricing-viewmore-1440.*`);
  - the Generate button readings.
  - Higgsfield credits convert at **$0.048333**: the Pro plan billed monthly, $29 for 600 credits, the middle of their three individual plans.
  - Each referenced model lists points: catalog settings (`when`), optionally limited to some workflows, and credits per N output or source seconds, or per image.
  - Where captures disagree, the lower price is used.
  - 16 models have a reference (36 configurations); 24 have none and sit at the floor.
- **Wiring:**
  - `pnpm db:seed:pricing` stores each point as `model_pricing.reference` (USD per unit of the model's rule). The reference follows the seed even on owner-overridden documents, because it is market data, not the override.
  - `priceFor` matches a point on the normalized settings and prices `hfUsd = usdPerUnit × the rule's units` (output seconds, source seconds, images, runs).
  - Quotes carry `hfUsd`, `targetCredits`, `floorCredits` and `pricedBy` (target, floor or markup).
  - The Generate button, the picker's "from" prices, the pricing page and `submitGeneration` all use `priceFor`.
  - The `/estimate` guard prices the estimate with the same `creditsFor(usd, hfUsd)`: a dearer API cost moves only the floor.
  - Admin overrides edit the API rules as before.
- **Outcome:** `docs/research/pricing-vs-higgsfield.md`.
  - Only 5 of 36 referenced configurations are at the target: Wan 3.0 Prime 480p, 720p and 1080p, Hailuo 2.3, and Soul 2.0. Soul 2.0 hits it only nominally: its 1-credit minimum is $0.01, while Higgsfield charges $0.0058.
  - The other 31 are floor-bound. For most video models, Higgsfield's consumer price is at or below its own API sale price.
  - Smaller annual and volume discounts bring Wan 3.0 to the target as well (8 of 36). Selling every credit at $0.01 with no affiliate cut reaches 12 of 36.
  - Nothing short of lower API prices gets Seedance, Kling 3.0, Grok Video or Wan 2.6 under Higgsfield.
  - `plans.ts` is unchanged; these are recommendations for the owner.
- **Tests:** `tests/billing-price.test.mjs` covers the floor derivation, a configuration at the target (Wan 3.0 Prime 720p, Hailuo 2.3), a floor-bound one (Seedance 2.5 480p), one with no reference (Ideogram 4.0, and Seedance 2.0 480p), the guard's pricing, and the reference file against the catalog. The submit and admin tests expect the floor: Ideogram at $0.50 now costs 90 credits, and the 9 s Genjutsu run 548.

**Mature content permission (lib/mature).**

- **Moderation stays on.** Higgsfield moderates every request (`nsfw`, refunded), and we never try to get around it. The only documented control is Marketing Studio Image's `moderation` (`auto` | `low`). That is all this permission unlocks.
- **Eligibility** (`eligibility.ts`, pure). A user is eligible in any of these cases:
  - they are an admin (always);
  - an admin granted it (`matureGrant: "granted"`);
  - they meet the usage rule: 18+ was confirmed at sign-in (`termsAcceptedAt`), the account is at least 90 days old, and each of the last three 30-day windows has at least one completed generation.
  - An admin's block (`"blocked"`) turns it off for everyone but admins.
- **Storage:** users store `matureGrant`, `matureGrantedBy`, `matureGrantedAt` and `matureOptIn`. Status reads use one count per window on the `{userId, createdAt}` index, and only when needed: the generator's settings for a gated model, a relaxed submit, and the admin page.
- **The user's switch:** an eligible user opts in with a "Mature content" switch at the end of the generator's settings dialog. It shows only for a model with a gated setting, and it explains that the switch only relaxes Marketing Studio Image's moderation to the provider's "low" level, which still blocks disallowed content.
  - The setting reads Moderation: Standard / Relaxed. It is hidden from everyone else, and a stored Relaxed value is reset to Standard for them.
  - Actions: `getMatureContentState` and `setMatureContent`, rate limited. Turning the switch on needs eligibility.
- **Enforcement:**
  - `submitForUser` calls `requireMatureAllowed` after catalog validation. A crafted `low` from a user who is not eligible and opted in is refused before any rate limit, charge or platform call.
  - `publishBlocker` refuses a run made with `low` ("can't be published to Community"), and `publicFilter` excludes such runs from every public read.
- **Admin:** `/admin/users/[id]` shows eligibility with the computed reasons, the grant and the user's switch, and offers Grant, Block and Reset to auto. `setUserMatureGrant` follows the guard pattern: `requireAdminWrite`, a zod input and an audit line.
- **Tests:** `tests/mature.test.mjs` (11) covers:
  - the windows, a gap in each window, the 90-day minimum and the 18+ confirmation;
  - grant, block and admins;
  - the database read;
  - the admin actions, including members being refused;
  - the switch;
  - a crafted `low` refused at submit;
  - the publish refusal.

**Small fixes (13.29 open items).**

- **Admin pill:** admins see an "Admin · Free generations" pill linking to `/admin` instead of the credit pill and Upgrade, in the header bar and the mobile sheet (`AdminPill`).
- **How it works:** the "How it works" model art lists only priced models (`useUnpricedModelIds`), so Soul Cinema no longer appears. While the prices load it shows unnamed rows.
- **Dev feed tile:** the empty grey tile in the dev feed did not reproduce.
  - On port 3200, with the mock and the dev media store, finished runs render: `/media/...` answers 200 and the image decodes.
  - `next dev` does not log `/media` requests, so the integration log only looked as if the media was never fetched. The grey tile is the placeholder shown until the image loads.
  - Output URLs do carry `APP_URL`'s origin, so `APP_URL` must match the dev port, as the README says. No code change.

**Live check** (port 3200, database `artifix-pricing`, mock on 4020):

- Generate showed Hailuo 2.3 at 21 (target) and Seedance 2.5 at 290 (floor).
- A new user saw neither Moderation nor the switch.
- After an admin's Grant, the switch appeared, Relaxed could be selected, the run went out with `moderation: "low"` and its tile rendered, and Publish was refused.
- The admin saw the pill.
- Screens: `docs/screens/artifix/pricing-admin-pill-1440.png`, `pricing-mature-switch-1440.png`.
- In headless Edge, a mouse click on an option of a Select inside the settings dialog did not select it; the keyboard works, and the inline tiles' selects work. This is worth a manual check.

- **Status:** Decided.

### 13.34 Phase 7 content and accessibility

**Scope:** brief §12 Phase 7 (our own media, no template placeholders, copy, legal drafts, a11y pass). Shot list and cost go to the owner before any real spend (13.16).

**Accessibility.** Audited with axe-core and Lighthouse (accessibility, desktop 1440, headless Edge) on the dev server.

| Page | Lighthouse before → after | axe after |
| - | - | - |
| `/` | 96 → 100 | clean |
| `/image` (signed out / in) | 97 / 97 → 100 / 100 | clean |
| `/video` | 97 → 100 | clean |
| `/audio` | 96 → 100 | clean |
| `/effects` | 95 → 100 | clean |
| `/effects/[slug]` | 96 → 100 | clean |
| `/community` | 96 → 100 | clean |
| `/g/[id]` | (no publication before) → 100 | clean |
| `/assets` | 92 → 100 | clean |
| `/pricing` | 97 → 100 | clean |
| `/account` | 100 → 100 | clean |
| `/login` | 96 → 100 | clean |
| `/studios` | 96 → 100 | clean |
| `/admin` | 96 → 100 | clean |
| `/legal/*` | — → 100 | clean |

- **Contrast:** secondary text was Quanta's `#828282` (3.8–4.4:1 on raised surfaces). `styles/theme.css` sets `--hf-color-text-secondary: #969696` (≥ 4.7:1 up to `#2a2c2e`); the 110 hard-coded `text-[#898A8B]` became `text-muted-foreground`. Tab labels, field descriptions and the sign-in captions used tertiary `#626262` (3:1) and now use secondary. White on the pink `TOP` / discount badges moved from `#FF005B` (3.9:1) to `#E0004E` (4.9:1).
- **Names:** generator tiles concatenated caption and value without a space ("Duration5s"), so the accessible name did not contain the visible text; `TileFace` adds a space. The "More" tile reads "Settings · N more" and is named by its text. The library's account row is named by its visible email when expanded. `Slider` now passes `aria-label`/`aria-labelledby` to each thumb's range input (it labelled only the root group).
- **Structure:** a screen-reader `h1` on the generator pages and `/g/[id]`; an `h2` before the effects grid (tiles are `h3`); the sign-in story is an `aside` landmark, and its live region announces only slides the user picks, not every 5 s of autoplay.
- **Focus:** a Tab walk on `/`, `/image` and `/pricing` found no traps; the prompt box gets a ring while its textarea has focus.
- **Reduced motion:** showcase videos never play under `prefers-reduced-motion`, like the effect covers.

**Dropdown inside a dialog (the 13.31 note).** Cause: z-index. `SelectContent` and `DropdownMenuContent` portal to `<body>` with `z-q-dropdown` (10), under the modal backdrop (30) and card (40), so the popup opened behind the dialog and a click hit the dialog row (an elementFromPoint probe confirmed it); the keyboard worked because focus moved into the listbox. Fix: both positioners use `z-q-popover` (50), the layer Popover and Tooltip already use. Inline selects are unaffected (they now also clear the sticky header). Verified: a mouse click on an option in the Kling 3.0 settings dialog selects it.

**Showcase media (`site_media`).**

- **Collection:** `site_media`, `_id` = slot key (`lib/site/media-keys.ts`): `explore.hero.{left,centre,right}`, `explore.signup`, `model.<family>`, `effect.<slug>`, `studio.<slug>`, `auth.{video,image,library}`, `empty.{1,2,3}`, and the script's inputs `base.frame-wide`, `base.frame-tall`, `base.clip`. Fields: url, kind (image/video), alt, generationId, modelId, prompt, apiUsd, timestamps.
- **Read:** `getSiteMedia()` (`lib/site/media.ts`) caches the map for 60 s per instance with a 2 s timeout fallback to `{}`; the root layout provides it (`SiteMediaProvider`). `SiteMediaFill` renders a slot's image or muted looping video (played only on screen) and falls back to the SVG art passed as children. Consumers: Explore hero, sign-up block and featured model cards; the generator model card; effect covers (gallery, detail, Explore strip) while the preset's `coverUrl` is still our art (an owner-set cover wins); studio cards and heroes; empty-state images; the sign-in story.
- **Script:** `pnpm media:showcase` (`scripts/generate-showcase.ts`). Each shot picks the first priced model and buildable workflow (`resolvePlane` + `priceFor`), attaching the base frame or clip where a workflow needs media; effects use their own model, settings and required inputs. It submits through `submitForUser` as an admin (0 credits; still billed by Higgsfield), finalizes with `finalizeGeneration` (copy into our storage), and records the slot. Studios reuse their lead model's family preview. Idempotent: a slot whose stored object still exists is skipped; `--force` redoes. `--dry-run` prints the list and cost; `--max-usd` (default 20) caps the estimated API spend; `--only`, `--email`, `--concurrency`, `--verbose`. The submit rate limit (10/min) and concurrency cap are waited out. Runs land in the admin's "Showcase media" project.
- **Dry run (current catalog and price table):** 65 slots (60 generations, 5 studio reuses), estimated Higgsfield API cost **≈ $24**; the biggest items are Cinema Studio 4 ($1.85–2.31 each), Genjutsu ($1.70), Seedance 2.5 ($1.29–1.62) and LTX 2.5 ($1.02–1.04) videos. Skipped: unpriced families (Soul Cinema; and new families without a price row yet) and audio families (no picture).
- **Verified against the mock** (`MONGODB_DB=artifix-showcase`, mock on 4030, dev on 3230): 60 made + 5 reused; a re-run made nothing; the Explore hero, model cards, effect covers, studios, sign-in story and generator model card rendered the generated media. Then the test database and the mock media were removed.

**Placeholders.**

- Replaced: `public/presets/placeholder-1..3.svg` (the template's "PLACEHOLDER-n" gradients, used by the sign-in story) are deleted; the story uses our own art in `public/showcase/auth-{video,image,library}.svg` until its slots have media.
- Kept as fallbacks (our own art, not template assets): `public/effect-covers/*.svg`, the Explore and model-card CSS/SVG art, the studio SVG art and the how-it-works step diagrams. Every one of them has a showcase slot, except the how-it-works diagrams (they explain steps rather than show output).
- Comments that promised "Phase 7 replaces this" now describe the slot fallback.

**Copy.** No user-visible "Higgsfield" outside admin/ops text (the `Higgsfield → Studio` provider label stays internal); no lorem or placeholder text. Metadata descriptions added for `/`, `/image`, `/video` and `/login`.

**Legal.** `/legal/terms`, `/legal/privacy` and `/legal/acceptable-use` are marked drafts (`components/legal/legal-draft.tsx`): a "Draft — to be replaced by the owner's legal text" notice, "Last updated: not yet published", a table of contents and numbered sections with "For the final text" notes. They cover 18+, credits and refunds for failed or blocked generations, AI-generated content and ownership, prohibited content (minors, non-consensual intimate imagery, deceptive impersonation), mature content, Community, and the affiliate program and payouts. They are not legal advice.

- **Status:** Decided. Owner actions: review the shot list and run `pnpm media:showcase --max-usd <n>` with the production key; replace the legal drafts with counsel's text.

### 13.33 Direct providers

**Context.** The owner wants Google (Veo video, Nano Banana images), OpenAI (GPT Image), ElevenLabs (speech, sound effects, music) and ByteDance's Seedream through BytePlus ModelArk, which Higgsfield's API does not offer, called directly beside Higgsfield.

**Decision.**

- **Catalog.** An entry gets `platform: "higgsfield" | "google" | "openai" | "elevenlabs" | "byteplus"` (default Higgsfield; `provider` keeps naming the model's maker). Provider workflow paths are records of `docs/provider-model-schemas.json` (retrieved 2026-10-25 from each provider's official reference and pricing page), and the ajv harness validates every request against them. Shipped: Nano Banana 2.1 and Nano Banana Pro (Gemini Interactions API), GPT Image 2 (generate and edit), Seedream 5.0 Pro and Flash (BytePlus ModelArk `POST /images/generations`, base64 answers), ElevenLabs Speech, Sound Effects and Music on `/audio`. Not shipped, with reasons in `docs/model-catalog.md` §9.2: **Veo** (shut down on the Gemini API on 2026-10-22; the GA models need the Gemini Enterprise Agent Platform with Cloud credentials, not a Gemini API key), Gemini Omni Flash (no duration control, so no up-front price), GPT Image 2.5 (no per-image price).
- **Adapters** (`lib/providers/*`, server-only): one `Provider` contract (`submit`, optional `status` and `cancel`) answering a normalized result (status, outputs as bytes or URL, plain error). Keys come from `GOOGLE_API_KEY`, `OPENAI_API_KEY`, `ELEVENLABS_API_KEY`, `BYTEPLUS_API_KEY` (each optional, with `*_API_BASE_URL` overrides that are https-only in production) and go only in the documented headers. References stay our own URLs in the stored body; the adapter inlines them (Gemini `data`, OpenAI and BytePlus data URLs), so no provider fetches our storage. Calls: per-attempt timeout and overall deadline, 429/5xx/network retried once, a timeout never.
- **Lifecycle.** `submitGeneration` keeps its checks, price, transaction (insert `pending_submit` + debit) and refund rules, and routes by platform. No provider documents an idempotency key, so the run is claimed `pending_submit → in_progress` with a conditional update and only the claimer calls (one call per generation; the reconciler's resubmit of a never-sent run uses the same claim). Every shipped model is synchronous: the call runs after the action's response (`after()`; generator routes get `maxDuration = 300`), its outputs are written straight to storage (`putBytes`) and the run completes on our URLs; a provider URL is never stored. A refusal is `nsfw`; anything else fails and is refunded, including a timeout (a synchronous call cannot be looked up; the operator is alerted that the provider may have billed it). Long-running operations (`accepted`) are polled by `finalizeGeneration`, the reconciler and the dev poller under the 15-minute rule and the 45-minute hard cap. Cancel: a run whose call has not started is canceled and refunded; once it runs, "already started" (no provider documents a cancel). Purge skips the Higgsfield delete.
- **Moderation.** Each provider's documented refusal becomes our `nsfw` (free, refunded, "Blocked by content filter"): Gemini 400 `safety` / `jailbreak` / `prohibited_content` / `blocklist`, OpenAI `moderation_blocked`, ElevenLabs Music `bad_prompt` / `bad_composition_plan`, BytePlus 400 `*SensitiveContentDetected*` (input text, input image, output image, with their variants). ElevenLabs documents no moderation code for speech or sound effects. Nothing is retried or rephrased. OpenAI documents a `moderation: "low"` control, so GPT Image's relaxed value joins the mature-content gate (lib/mature/gate.ts), exactly like Marketing Studio Image's; no other provider documents one.
- **Hidden, not inert.** A provider without its key leaves the pricing table (picker, prices and submit), the header menus and Explore; a `?model=` link to one opens the page's default model; `/audio` shows the honest state until ElevenLabs is configured (13.21). The voice picker is a `lookup` (`elevenlabs-voices`) served by `/api/lookups` with the server's key.
- **Pricing.** Provider list prices (`lib/billing/provider-pricing.ts`) seed `model_pricing` with the 13.31 policy: 70% of Higgsfield's consumer price where its table lists the model (Nano Banana Pro, GPT Image, Seedream), else the markup, never below the floor. Token-billed parts no page ties to one request get a named per-run allowance. Speech is priced per 1,000 characters of the prompt (new rule type `per_character`). Rows in `docs/research/pricing-vs-higgsfield.md`; every configuration is floor-bound except Seedream 5.0 Flash (at the target) and a 5 s sound effect.
- **Mocks.** `pnpm providers:mock` (`scripts/mock-providers`, loopback only, refuses production) speaks the documented shapes with fixture media and `[mock:nsfw|fail|busy|invalid|slow]` triggers, for all four providers.

- **Status:** Decided. Owner actions: decide on Veo through the Gemini Enterprise Agent Platform (needs a Google Cloud project and service account); set the provider keys; check the allowances against a real key's usage.

### 13.35 Phase 8 hardening and deploy

**Date:** 2026-10-25. **Refines:** 13.22 (security headers, bundle check), 13.25 (copy sources), 13.30 (payouts), brief §10 and §12 Phase 8. Built and verified offline; the owner's keys are pending.

- **Security audit:** `docs/security-audit.md` (findings F1–F11 and the checklist over all 59 server actions and 11 route handlers). Fixed: pending two-factor sessions leaking their user through next-auth's server `auth()` (F1, found by E2E before release); payouts after unanswered provider calls are held for review instead of failed, so funds that may already be paid are never released twice (F2; `unclearAt`, `heldForReview`); the full CSP (F3); bundle-check key formats for the providers, Resend and Xendit (F5); a per-user limit on `/api/lookups` (F6); the projects store dropping a project created during a second list load (F7). Accepted with notes: DNS rebinding on copy sources (set `COPY_SOURCE_HOSTS`), `X-Forwarded-For` trust (Vercel only), `https:` media in the CSP until `CSP_MEDIA_HOSTS` is set, inline styles.
- **CSP:** built per request in `proxy.ts` (`lib/security/csp.ts`), with a nonce Next.js puts on its own scripts and `'strict-dynamic'`; the proxy now runs on every route but static output and prefetches (its redirect for signed-out account pages is unchanged). `next.config.ts` keeps the static headers and adds `Permissions-Policy`. No Stripe.js is loaded (hosted Checkout and Portal). New optional env `CSP_MEDIA_HOSTS`.
- **E2E:** Playwright 1.64 with the installed Edge (`channel: "msedge"`), `e2e/*.spec.ts`, `pnpm e2e`. The global setup starts the local stack (the dev MongoDB or a new one, a fresh `artifix-e2e` database with `db:init` and both seeds, the mock Higgsfield with fast timings, the mock providers, `next dev` on 3310 with `NEXT_DIST_DIR=.next-e2e`, webhooks on); `pnpm e2e:stack` with `E2E_REUSE=1` keeps it between runs. Waits are on the network, the page and the database (`until`, `expect.poll`), never fixed sleeps. Server actions are called as the browser calls them (the dev manifests give their ids) for the cross-user checks. Stripe top-ups are signed test events (`STRIPE_WEBHOOK_SECRET`), not a live checkout. `--project=remote` (with `E2E_BASE_URL`, optionally `E2E_MONGODB_URI`) skips the `@mock` scenarios.
- **Deploy:** `vercel.json` (crons: reconcile every minute, which needs Vercel Pro; affiliates every 15 minutes; the build command), `docs/deploy.md` (ordered owner checklist, every variable for Production and Preview, `SKIP_ENV_VALIDATION` never in production, Atlas TLS and network access, R2 with `docs/r2-cors.json`, the Stripe live-mode checklist, the Resend domain, provider and payout keys, the owner admin and the two-factor bootstrap as the first step after deploy). **`pnpm db:init` is a manual step** against each environment's URI (idempotent; re-run after index changes), not a build step: builds never hold database credentials and preview builds never touch production. `docs/runbook.md` covers the incidents, alerts, backups and the showcase command.
- **Cleanup:** the old `.next-3xxx` folders and the stale `tsconfig.json` includes are gone; the test databases are dropped (the dev database `artifix-studio` is kept) with the media folders of their users; media folders whose owner could not be identified were left.
- **Status:** Decided. Owner actions: docs/deploy.md.

### 13.36 GPT Image 2.5 with a token reserve

**Date:** 2026-10-25. **Refines:** 13.33 (GPT Image 2.5 was "not shipped: token rates only"), 13.31 (pricing policy). Owner requirement, relayed by the lead.

- **Docs read (2026-10-25):** the GPT Image 2.5 model page (`gpt-image-2.5-flare` and `gpt-image-2.5-sunburst`, snapshots `-2026-09-08`; text input $5, image input $8, image output $30 per 1M tokens; quality low, medium, high, xhigh, max), the image generation guide, and openai-node `src/resources/images.ts` (`ImagesResponse.usage { input_tokens, input_tokens_details { image_tokens, text_tokens }, output_tokens, output_tokens_details? { image_tokens, text_tokens } }`, `n` 1–10, up to 16 input images). **Output tokens are a documented formula**, not a table: the guide's calculator gives the long side `patches[quality]` (2.5: 16/24/48/64/96; 2: 16/48/96), scales the short side by the aspect ratio (half to even) and returns `ceil(grid × (2,000,000 + w·h) / 4,000,000)`; 1024×1024 is 196 / 439 / 1,756 / 3,122 / 7,024. Input image tokens and a text-output rate are not documented. Records `openai/gpt-image-2.5/images/*` in `docs/provider-model-schemas.json`.
- **Catalog:** one entry `gpt-image-2.5` (generate + edit, platform openai, hidden without `OPENAI_API_KEY`) with a Variant setting (Flare default, Sunburst), quality low–max, the three recommended sizes, up to 4 references, and `moderation` gated by lib/mature like GPT Image 2.
- **Rule `token_reserve`** (`lib/db/schemas.ts`, `lib/billing/price.ts`): the reserve is the most a request can use: the formula's output tokens × images; prompt tokens ≤ 3 per UTF-16 unit + 64 (a byte-level BPE token is at least one UTF-8 byte, a unit at most 3 bytes); 8,000 tokens per reference image (above GPT Image 1's documented high-fidelity maximum of 6,692); 128 text output tokens per image at the image output rate. USD → credits with the 13.31 policy (70% of Higgsfield's version-less "GPT Image" row when higher, never below the floor). The quote carries `upTo`; the button reads "Generate ✦ up to N". The admin editor takes the rule as JSON.
- **Settle** (`lib/generations/settle.ts`): on completion the reported usage is priced with the rates and policy stored on the run (`tokenReserve`); the difference comes back as `generation_settle` entries, one per debit entry (the bucket debited last refilled first), in the transaction that sets `usage`, `actualUsd`, `actualCredits`, `settledAt` and lowers `cost`; a second completion finds `settledAt` and does nothing. Usage above the reserve keeps the reserve and raises `[billing][alert] token usage above the reserve` (raise the bounds). Admin runs record the actual cost and refund nothing. The credit history reads "Unused credits returned".
- **Reserve vs typical settled cost, 1024×1024, 100-character prompt, no references** (credits): low 4 → 4 and medium 4 → 4 (both at the 70% target), high 11 → 10, xhigh 18 → 17, max 39 → 38 (floor-bound). A reference reserves 8,000 tokens ($0.064) and the mock reports 1,500, so edits refund the most.
- **Tests:** `tests/token-reserve.test.mjs` (the formula, reserve ≥ worst-case actual for every quality × size × references × prompt including CJK and emoji, the label, usage parsing, settle once with a split debit, duplicate completion, the over-reserve alert, the admin waiver, a blocked run refunding the whole reserve); the OpenAI mock reports usage by the formula (`[mock:overuse]` for the alert path); E2E `features.spec.ts`.
- **Status:** Decided. Owner action: OpenAI Organization Verification; compare the bounds with a real key's usage.

### 13.37 Two-factor sign-in, lockout recovery, support role and support email

**Date:** 2026-10-25. Owner requirements, relayed by the lead (the corrected version: a session is unusable until verified).

- **Who:** role admin or support, every `ADMIN_EMAILS` / `SUPPORT_EMAILS` address, and every account that ever enrolled (`users.twoFactorEnabled`, kept after a demotion). Everyone else signs in by link alone.
- **Pending sessions, one central place:** the Auth.js session callback asks `gateSession` (`lib/auth/two-factor.ts`) and answers a pending session with `twoFactor: "pending"` and `user: undefined`; `readSession()` in `lib/auth/current-user.ts` drops it, so `getCurrentUserId()`, `getCurrentUser()`, the viewer and every page, action and route handler see it as signed out. The root layout sends its pages to `/login/2fa` (proxy.ts passes the path in `x-artifix-path`). A pending session left 15 minutes, or with 5 wrong codes (or 5 in 10 minutes for the user), is revoked; a verification lasts `ADMIN_2FA_SESSION_HOURS` (12) on that session (`session_two_factor`, keyed by the token's SHA-256) and ends at sign-out.
- **TOTP:** RFC 6238 SHA-1, 6 digits, 30 s, ±1 step, a step accepted once (`lastStep`); secrets sealed with AES-256-GCM (`lib/payouts/seal.ts`, purpose `admin-totp-v1`); the QR code is a server-rendered data URL (`qrcode` 1.5.4) next to the manual key.
- **Enrollment needs a bootstrap code:** `pnpm admin:2fa-bootstrap <email>` prints a single-use code valid 30 minutes (hash stored), so an inbox alone can never attach an authenticator. Then the first code, then 10 recovery codes shown once (hashes stored). `/admin/security`: new recovery codes or remove the authenticator, each with a current code. `pnpm admin:reset-2fa <email>`: break-glass (clears enrollment, revokes every session).
- **Lost authenticator by SMS (SIM-swap safe):** a fresh link session plus a Twilio Verify code to one of `ADMIN_RECOVERY_PHONES` (picked masked) schedules the reset **24 hours** out; the account's email, `OWNER_RECOVERY_EMAIL` and both phones get a one-click cancel link (a button on the page, so link scanners cannot use it); after the delay the next sign-in enrolls without a bootstrap code. SMS never signs in. 3 SMS per hour per account, 5 code attempts per session. `lib/sms`: `SmsProvider` with a Twilio adapter (Verify `…/Verifications` and `…/VerificationCheck`, Messages for the notices, basic auth, from Twilio's docs) and a development mock writing to `.data/dev-sms`; the option is hidden without numbers and a provider. Numbers are masked everywhere (`+63•••••2004`); the real ones live only in `.env.local` and the host's env.
- **Owner copies:** `lib/auth/security-events.ts` logs `[auth][audit]` (ids only) and emails `OWNER_RECOVERY_EMAIL` for bootstrap codes, enrollments, recovery codes used or replaced, revoked sessions and every reset step (`lib/email/notice.ts`, the same transport, without React Email). For a support account the reset and cancel links reach the owner as well as the support mailbox.
- **Support role:** `SUPPORT_EMAILS` → role `support` at sign-in (promote/demote like ADMIN_EMAILS). `requireSupport` / `requireSupportPage` (admins pass too) open `/admin/users`, `/admin/users/[id]` (read-only: no credit adjustment or mature grant), `/admin/generations`, `/admin/moderation` (dismiss/unpublish) and `/admin/security`; every other admin page is a 404 and every other admin action "Not found."; the nav shows only those sections; support generations are charged normally.
- **Support email:** `SUPPORT_EMAIL` (optional, default support@artifix.ai; `lib/support.ts`) on `/support` (new), the footer's Company column, the two-factor pages, the 404 and error pages, the account and affiliate pages, the legal drafts, and the magic-link and credits-added emails. The mailbox must exist (docs/deploy.md).
- **Tests:** `tests/two-factor.test.mjs` (RFC vectors, drift, the gate for every kind of account, bootstrap single use, replay, recovery codes once, 5-attempt revocation, pending expiry, 12-hour expiry, the break-glass, the Twilio adapter's calls, the SMS path with cancel and the 24-hour delay, SMS limits), `tests/support-role.test.mjs`; E2E `accounts.spec.ts` (member, admin with enrollment and a second session by recovery code, support, SMS recovery and cancel).
- **Status:** Decided. Owner actions: docs/deploy.md step 11 (bootstrap the owner and support accounts), Twilio Verify and Messaging services, the support mailbox.

### 13.38 Mature content: off by default, six months when on

**Date:** 2026-10-25. **Refines:** 13.31 (the mature permission). Owner change, relayed by the lead.

- **Kill switch:** `MATURE_CONTENT_ENABLED` (optional flag, unset = off). Off, the feature does not exist: `getMatureStatus` answers not eligible for everyone (admins included), so no switch and no Moderation setting (stored relaxed values reset to Standard), the admin grant panel is hidden and `setUserMatureGrant` is refused, and `requireMatureAllowed` rejects a relaxed value from anyone at submit. Keeps it out of payment-processor business reviews.
- **On:** eligible after six consecutive 30-day windows each with a completed generation, an account at least 180 days old and the 18+ confirmation, or an explicit admin grant (admin sessions are two-factor verified, 13.37); an admin block still wins.
- **Out of the package:** never mentioned on /pricing, plan cards, comparison, FAQ, Explore, navigation, marketing copy or emails; visible only in the generator's settings dialog to eligible users and on /admin/users/[id]. The acceptable-use draft keeps a generic "Content filters" section without advertising the feature.
- **Tests:** `tests/mature.test.mjs` (six windows, 180 days, the flag off path); the E2E stack turns it on for its mature case.
- **Status:** Decided.

### 13.39 Paddle replaces Stripe

**Date:** 2026-10-26. **Supersedes:** the Stripe parts of 13.28 (billing) and 13.30 (affiliate coupons, Stripe Connect payouts). Owner decision: Stripe does not support businesses in the Philippines, where the owner is based (stripe.com/global, checked 2026-10-25). Paddle Billing accepts PH sellers and is the merchant of record (it sells to the customer, handles sales tax and VAT, fraud and chargebacks, sends receipts and pays out to the owner).

- **Docs read (2026-10-26, developer.paddle.com):** authentication (Bearer key, `pdl_live_apikey_` / `pdl_sdbx_apikey_`, hosts `api.paddle.com` and `sandbox-api.paddle.com`), signature verification (`Paddle-Signature: ts=…;h1=…`, HMAC-SHA256 of `ts:rawBody` with the destination's `pdl_ntfset_` key, several `h1` during a rotation), create transaction, Paddle.js (`cdn.paddle.com/paddle/v2/paddle.js`, `Paddle.Environment.set("sandbox")`, `Paddle.Initialize({ token })`, `Paddle.Checkout.open({ transactionId })`), create customer portal session, update subscription (`proration_billing_mode`, `on_payment_failure`), discounts (create, list by `code`, recurring discounts counted in billing periods from the first transaction), the transaction, subscription and adjustment events, adjustments (live refunds `pending_approval` until Paddle approves, chargebacks created automatically), and the sandbox differences (refunds auto-approved every 10 minutes, 3 webhook retries).
- **Seam (`lib/billing/paddle.ts`):** env, API calls (`paddleRequest`, errors as status + Paddle code only), signature check (5-minute tolerance; replays are no-ops anyway because of the event dedupe), the `PADDLE_PRICE_*` mapping. Unchanged: plans.ts, the ledger, buckets, the admin waiver, receipts and credit semantics.
- **Checkout (`lib/billing/checkout.ts`):** the server creates the transaction (`POST /transactions`: the price, `customer_id` once known, `custom_data` {userId, kind, plan/interval or pack, affiliateCode} and the affiliate `discount_id`) after checking the price against plans.ts (`GET /prices/{id}`: USD, amount, 1-month/1-year cycle or none). The browser opens it with Paddle.js in an overlay (`lib/billing/paddle-client.ts`) and returns to `/account/billing?checkout=success`. An active subscriber picking another plan or interval is switched in place (`PATCH /subscriptions/{id}`, `prorated_immediately`, `prevent_change`); the same plan, or a non-active one, opens the portal. Paddle creates the customer at the first checkout; the webhook stores `users.paddleCustomerId` (unique, sparse).
- **Never trusted from custom_data:** amounts and credits. A pack grants `topupCredits(pack from the signed price id, the buyer's plan when paid) × quantity`, because Paddle.js can open a checkout with any customData from the public token. custom_data only names the account (cross-checked with the linked customer) and the affiliate code (validated again on attribution).
- **Webhook (`/api/webhooks/paddle`, `lib/billing/webhook.ts`):** insert-first dedupe in `billing_events` (was `stripe_events`). `transaction.completed`: a pack → top-up grant (refId = transaction id) and receipt; a plan price with origin `web`/`api` (first payment) or `subscription_recurring` (renewal), or `subscription_update` with an amount paid → bucket reset, plan and renewal date; `subscription_charge` and `subscription_payment_method_change` change no credits. `subscription.created/updated/activated/canceled/past_due/paused/resumed/trialing` → plan sync (`scheduled_change.action = cancel` is "cancels at period end"; `canceled` → Free and plan credits to 0). `adjustment.created/updated` once `approved`, for `refund`, `chargeback` or `chargeback_warning` → claw back the refunded share of a pack (never below 0, once per adjustment id, `payment_refund` ledger reason), flag `billingReview`, and reverse the commission share. Every completed paid transaction is stored in `billing_payments` (source `paddle_transaction`; `refundedCents` sums the adjustments).
- **Affiliates (13.30 kept: 10% off and 10% commission for 12 months):** codes live only in our database (no per-code sync; the `stripeSync` fields, the admin "Sync" action and the cron step are gone). Checkout attaches a shared catalog discount found by our code or created on first use, never enabled for checkout: `ARTIFIXAFF10M{n}` (recurring for n monthly periods, n = the months left in the window), `ARTIFIXAFF10Y{n}` (annual: 12 months = 1 period), `ARTIFIXAFF10ONCE` (packs). Commission = 10% of `grand_total − tax` (the net paid after the discount), rounded down, as before.
- **Payouts:** the `stripe_connect` method, its provider and `STRIPE_CONNECT_ENABLED` are removed; PayPal, Wise and Xendit (GCash) remain.
- **Env:** `PADDLE_ENV` (sandbox default | production; the API key prefix must match), `PADDLE_API_KEY`, `PADDLE_WEBHOOK_SECRET`, `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN`, `PADDLE_PRICE_*` (6 plan prices, 3 packs). The production feature `stripe` is now `paddle`. All `STRIPE_*` variables and the `stripe` package are gone.
- **CSP (`lib/security/csp.ts`):** with a client token, `cdn.paddle.com` (script, style, img, connect), the checkout frame (`buy.paddle.com` / `sandbox-buy.paddle.com`) and the hosts Paddle.js v2 calls (`create-checkout`, `api`, and `public.profitwell.com` for Retain on production; the `sandbox-` hosts in sandbox). Paddle documents only the CDN; the other hosts are the ones named in the Paddle.js v2 source (2026-10-26). `form-action` is `'self'` only. The bundle check flags Paddle API keys and notification secrets; the client token is public by design.
- **Review and the mature feature:** Paddle reviews the business and the website before a live account can sell. `MATURE_CONTENT_ENABLED` stays unset (13.38), and the planned ID/age verification remains open.
- **Fees:** `pricingPolicy.cardFeeRate` (3.5%) was set for Stripe; Paddle's merchant-of-record fee is higher. Left unchanged here for the owner to review, since it moves the price floors.
- **Tests:** `tests/billing-paddle.test.mjs` (signed and forged deliveries, rotation, top-up once at the plan rate, renewals and upgrades, subscription sync, pending vs approved refunds, chargebacks, checkout transactions, plan switch, portal, price mismatch, missing keys), `tests/affiliate-flow.test.mjs` (Paddle discounts by code, attribution, commission, refunds per adjustment), the env, CSP and bundle-check tests; the E2E top-up and affiliate scenarios post signed `transaction.completed` events.
- **Status:** Decided and built. Owner actions: docs/deploy.md "Paddle checklist" (sandbox run-through first, then business verification and live).

### 13.41 Local GPU mode

**Date:** 2026-10-26. Owner project (docs/status.md "Local GPU mode"), built by the lead's request.

- **Scope:** `/admin/local-gpu` plus `/api/admin/local-gpu` (GET jobs and, with `?status=1`, connection/models/missing nodes; POST multipart `submit | longform | cancel | retry`) and `/api/admin/local-gpu/file` (outputs from local disk). Admin only via `getAdmin()`; a session still waiting for its authenticator code is signed out (13.37), so this means admin plus verified 2FA. Support and members get 404 / "Not found.". POSTs need a same-origin `Origin` and count toward the admin write limit.
- **Only when configured, never in production:** `LOCAL_GPU_URL` (ComfyUI base URL) plus optional `LOCAL_GPU_TOKEN` (sent as `Authorization: Bearer` for a reverse proxy in front of a rented server), `LOCAL_GPU_DATA_DIR`, `LOCAL_GPU_FFMPEG`. Read from `process.env` (`lib/local-gpu/config.ts`), kept out of the deploy env schema on purpose. `NODE_ENV=production` refuses everything.
- **Local only:** job records (`jobs.json`), uploads and outputs live under `.data/local-gpu/` (gitignored). Nothing reaches MongoDB (except the shared admin rate-limit counter), R2, the feed, the showcase, the ledger (0 credits) or any cloud provider. No publish, share or export.
- **ComfyUI client (`lib/local-gpu/comfy-client.ts`):** POST /prompt, GET /history/{id}, GET /view, POST /upload/image (subfolder `artifix`), GET|POST /queue (`delete`), POST /interrupt, GET /system_stats, GET /object_info. Routes checked against docs.comfy.org "Routes"; both combo formats are parsed.
- **Workflows (`lib/local-gpu/templates/*.json`, API format with `{{placeholders}}`, `lib/local-gpu/workflows.ts`):** SDXL t2i, SDXL i2i, SDXL face reference (IP-Adapter FaceID Plus V2), Flux GGUF t2i (ComfyUI-GGUF), Wan 2.1 1.3B t2v and Wan 2.1 Fun 1.3B InP i2v (480p, 81 frames at 16 fps; VideoHelperSuite MP4), and the Ultimate SD Upscale tiled upscale (×2 ≈ 2K, ×4 ≈ 4K). 8 GB defaults: native sizes, VAEDecodeTiled, fp8 encoders. Params are clamped, file names validated, Wan frames forced to 4n+1. A LoRA is inserted after the model loader (LoraLoader for SDXL, LoraLoaderModelOnly for Flux/Wan) with every link rewired. Missing nodes come from `/object_info`, with a setup message naming the pack.
- **Queue (`jobs.ts`, `runner.ts`, `server.ts`):** an in-process worker ticks every 4 s while jobs are active: submit → poll history → download via /view → label → save. An unreachable ComfyUI leaves the job waiting (overnight-safe); other errors fail it. Cancel interrupts the running prompt or deletes it from the queue. Retry requeues unfinished steps and keeps finished clips.
- **Long-form (`longform.ts`):** N clips, up to 120. Clip 1 is t2v, or i2v from an attested start image; each next clip is i2v from the previous clip's last frame (ffmpeg `-sseof -1 -update 1`). The clips are stitched with ffmpeg concat or an `xfade` chain (crossfade ≤ 2 s); the seed is the job seed + clip index. ffmpeg is detected in this order: `LOCAL_GPU_FFMPEG`, the optional `ffmpeg-static` package, `ffmpeg` on PATH. Video jobs are refused without it. No dependency was added.
- **Safeguards:**
  - The server-side minor filter (`prompt-filter.ts`) checks the positive prompts. It blocks the conservative term list, ages under 18, and 10–17 next to a person word; counts such as "1girl" or "two women" pass.
  - Every upload needs the attestation "This face is AI-generated, or I have the person's written consent". It is stored as `{statement, acceptedAt, adminId, upload}` in the job.
  - The UI copy prohibits real people without consent and public figures.
  - Outputs are labeled AI-generated: PNG tEXt (Comment/Disclaimer/Software), and the MP4 `comment`/`description` via ffmpeg. A visible drawtext corner label is on by default; when it cannot be drawn, the job shows "no visible label".
- **Face detail and characters (coordinator addition):**
  - **FaceDetailer:** an optional Impact Pack pass (`FaceDetailer` + `UltralyticsDetectorProvider`, `bbox/face_yolov8m.pt`) on the SDXL workflows, between decode and SaveImage. It is on by default when `/object_info` has both nodes; the server re-checks at submit and drops it when they are missing.
  - **LoRAs:** up to 4 per job, chained (`lora0…lora3`).
  - **Character presets** (`lib/local-gpu/characters.ts`, `characters.json` on local disk): model family, model, LoRAs with weights, a face reference with its attestation, base prompt and negative, a seed policy (fixed, or locked variations seed…seed+n−1) and sampler defaults.
  - **Applying a preset:** works on any workflow, long-form included. The model and LoRAs apply only within the same family; the face fills the face-reference and img2img workflows when nothing is uploaded; base prompts are checked by the minor filter at save and at submit.
- **Mock:** `scripts/mock-comfyui` (`pnpm comfy:mock`, port 8189, optional `--token`, `[mock:error]` trigger).
- **Tests:** `tests/local-gpu.test.mjs` covers injection, clamping, LoRA rewiring, missing nodes, the filter (blocks and allows), attestation, the production and unconfigured refusals, admin-only access through the real guard, the client against the mock (token, submit → history → view, errors), the runner (labeled PNG, cancel, retry, failure), PNG tEXt and the long-form plan and stitch arguments.
- **Unverified:** the templates against real custom-node versions and model file names, VRAM on an RTX 4060, and ffmpeg drawtext fonts (docs/local-gpu.md "Verified vs unverified").
- **Status:** Decided and built. Owner actions: docs/local-gpu.md (install ComfyUI, nodes, models, ffmpeg), plus a first real run of each workflow.

### 13.42 Local AI clipper

**Date:** 2026-10-26. docs/specs/ai-clipper.md path A ("admin local path"), built by the lead's request.

- **Scope:** `/admin/clipper` (admin nav "Clipper"), `/api/admin/clipper` (GET jobs + setup; POST JSON `link | render | cancel | retry`), `/api/admin/clipper/upload` (raw video body, streamed to disk; excluded from the `proxy.ts` matcher so the proxy's 10 MB body buffer cannot truncate it) and `/api/admin/clipper/file` (streams clips, ZIP, notes). Admin via `getAdmin()` (= admin + verified 2FA, 13.37), 404 for everyone else; POSTs need a same-origin `Origin` and count toward the admin write limit. `NODE_ENV=production` refuses. It does not need `LOCAL_GPU_URL`.
- **Local only:** `lib/clipper/*`; jobs in `<LOCAL_GPU_DATA_DIR>/clipper.json` (the shared `createJsonFile` from `lib/local-gpu/jobs.ts`), files in `clipper/<id>/`. No MongoDB (except the admin rate-limit counter), R2, ledger (0 credits) or feed.
- **Sources (`source.ts`, `download.ts`):** upload (MP4/MOV/WebM, ≤ 4 GB) or an https link. Drive → `drive.usercontent.google.com/download?id=…&export=download&confirm=t` (skips the large-file scan page); Dropbox → `dl=1`; other hosts must end in a video extension. YouTube, TikTok and Instagram are refused by name with the spec's message. Every redirect hop is https, not blocked, and resolves to public addresses (`isPrivateAddress`); the response must be `video/*` (or octet-stream for Drive/Dropbox) and ≤ 4 GB; sources ≤ 3 h with audio. The rights checkbox is stored as `{statement, acceptedAt, adminId}`.
- **Transcription:** `scripts/clipper/transcribe.py` (faster-whisper, word timestamps, VAD filter, int8_float16 on CUDA; also RMS loudness per second), run with `LOCAL_CLIPPER_PYTHON`, model `LOCAL_CLIPPER_WHISPER_MODEL` (default `small`). `--check` detects a missing install and the page shows the setup message. The lead's naming replaces the spec's `scripts/clipper-whisper/` + `CLIPPER_WHISPER_CMD`.
- **Plan (`planner.ts`):** the OpenAI Responses API (`openAiJsonResponse` in `lib/providers/openai.ts`: `POST /responses`, `text.format` json_schema strict, `store: false`, output read from `output[].content[].output_text`), transcript text only, validated by zod plus sentence snapping, bounds and overlap checks, one retry, then the heuristic. Heuristic: every sentence-aligned 15–90 s window scored by its opener (hook phrases, questions, numbers, loudness) ×2, the mean, a 25–50 s sweet spot and a penalty for ending on a question; greedy non-overlapping pick; titles from the strongest sentence; 3–8 hashtags from keywords.
- **Render (`captions.ts`, `ffmpeg-args.ts`, `worker.ts`):** `-ss/-t` re-encode; 9:16 `crop=w=min(iw\,ih*9/16):h=min(ih\,iw*16/9)` + `scale=1080:1920`, or the original aspect; ASS captions (Bold and Boxed: one event per word with the active word in the accent and a 112 % pop; Karaoke: `\kf` sweep; ≤ 2 lines of 32 chars; bottom/right margins per platform: TikTok 24 %/14 %, Reels 22 %/12 %, Shorts 20 %/10 %) burned with `subtitles=` (relative file name, ffmpeg runs in the job folder, so no Windows path escaping); optional 0.4 s video/audio fades; libx264 or `h264_nvenc`. No AI label (real footage). An in-process worker runs one job at a time; cancel kills the running process; retry resumes; the batch ends with a store-only `clips.zip` (`zip.ts`, no dependency) and `clips.txt`.
- **Not built (spec path A later / path B):** speaker tracking, xfade transitions, music/SFX ducking, loudnorm, SRT/VTT export, the Shotstack path for site users.
- **Tests:** `tests/clipper.test.mjs`: link normalization and refusals, whisper parsing, the heuristic on `tests/fixtures/clipper-transcript.mjs`, LLM plan validation and Responses parsing, ASS timing/highlight tags/margins and line limits, ffmpeg argument snapshots and probe parsing, the ZIP writer, the production refusal and admin-only access through the real guard.
- **Unverified:** a real faster-whisper run on the RTX 4060, the live OpenAI call, caption looks on device.
- **Status:** Decided and built. Owner actions: docs/local-gpu.md §10 (Python, faster-whisper, CUDA wheels, ffmpeg with libass).

### 13.43 Admin movie creator (lean)

**Date:** 2026-10-26. The owner's "movie creator" (docs/status.md "Long video mode"), built lean and admin-only by the lead's request.

- **Scope:** `/admin/movies` (admin nav "Movies"), `/api/admin/movies` (GET jobs with cost previews, shot models, the admin's library images, setup; POST JSON `plan | save | render | cancel | retry`) and `/api/admin/movies/file` (the MP4 from local disk). Admin via `getAdmin()` (= admin + verified 2FA, 13.37) in `lib/movies/access.ts`, 404 for everyone else; POSTs need a same-origin `Origin` and count toward the admin write limit. `NODE_ENV=production` refuses. Job records in `<LOCAL_GPU_DATA_DIR>/movies.json` (shared `createJsonFile`), files in `movies/<id>/`.
- **Plan (`lib/movies/plan.ts`):** OpenAI Responses via `openAiJsonResponse` (strict json_schema `{scenes: [{prompt, duration, camera, narration}]}`, model `MOVIE_OPENAI_MODEL`, default `gpt-5-mini`), zod-validated, durations snapped into the shot model's documented range (range+step, or enum values), one retry, then the heuristic: N = target ÷ ~8 s (snapped), the logline's sentences spread over N equal scenes with story beats, narration where the sentence changes. Max 240 scenes; 10 s–60 min. The plan stays editable (`draft`) until Generate.
- **Models (`lib/movies/models.ts`):** any priced, visible catalog video entry in the Create tab with a text-to-video or image-to-video workflow; the duration range, resolutions and aspects come from that workflow's settings; start-frame and reference support from the workflows' media roles (`resolveWorkflow`). Plus "Local GPU (Wan 2.1 1.3B)" when `LOCAL_GPU_URL` is set: one 13.41 long-form job (≈5 s clips, i2v from the previous last frame), whose clips are copied in; no references there.
- **Continuity:** shot 1 gets the references (or the first one as its start frame on start-only models); later shots start from the previous shot's last frame (`lastFrameArgs`, stored with `getStorage().putBytes` under `u/{admin}/uploads/` plus a complete `uploads` row, so `requireOwnedMedia` accepts it), keeping the references only when one workflow takes both; with continuation off, references go to every shot. Shot audio is off (`generateAudio: false`); narration and music replace it.
- **Generate (`worker.ts`):** one job, one shot at a time, through `submitForUser` as the admin (catalog validation, owned media, provider moderation, plan concurrency and the global cap, admin waiver 13.28): a cap/busy/too-fast refusal waits 15 s and retries; the run is polled from MongoDB with `finalizeGeneration` every 15 s (45 min timeout) and downloaded. Narration: `elevenlabs-tts` (Eleven v4, the picked voice) per scene line; music: `elevenlabs-music`, instrumental, ≤ 300 s. Our minor filter also checks Local GPU prompts. SFW only (UI copy).
- **Cost preview (`cost.ts`):** `priceFor` per shot with its roles, plus TTS per line and music, from the live pricing table; unpriced items counted; time ≈ 2 min/shot cloud, 4 local, + assembly. Shown as the list cost / provider bill estimate, since admin runs are waived. The disclaimer checkbox is required and stored `{statement, acceptedAt, adminId}`.
- **Assembly (`assemble.ts`):** each shot normalized (scale+pad to the aspect at the chosen resolution, 24 fps, no audio), joined with `concat` or an `xfade` chain (≤ 1 s, at most half the shortest shot, per-shot offsets from probed lengths), then one mix: narration `adelay`ed to each scene start + 0.3 s and `amix`ed, music `-stream_loop -1`, trimmed, 0.35 volume, 2 s fade-out and `sidechaincompress`-ducked under the narration, optional burned captions (clipper `buildAss`, bold preset, words spread ~0.4 s each from the narration text), AI-generated MP4 metadata (`MP4_METADATA`).
- **Cancel/retry:** cancel stops between steps and kills ffmpeg (and cancels the Local GPU job); a submitted generation keeps running and retry picks it up by id; failed shots and lines are resubmitted, finished ones kept.
- **Tests:** `tests/movies.test.mjs`: plan validation, snapping and edits, the heuristic, continuation planning against the real catalog (Seedance planes route through `resolvePlane`), the cost math against `priceFor`, ffmpeg normalize/join/mix snapshots and caption timing, the production refusal and admin-only access through the real guard.
- **Unverified:** a live OpenAI plan, real shots end to end (pipeline polling, last-frame upload, ElevenLabs), the ffmpeg graphs on a real ffmpeg (sidechaincompress, xfade, libass), narration longer than its scene (overlaps the next one), and the Local GPU path.
- **Not built (future):** the user-facing version with credits, the plan caps (Free 30 s … Ultra 30+ min) and the Ultra consistency tier (fixed seed/style, continuity check).
- **Status:** Decided and built (admin-lean).

### 13.44 Local-only owner tools (no paid APIs)

**Date:** 2026-10-26. The owner: the clipper, the movie creator and the AI OFM engine (Local GPU mode) must run "without Higgsfield API, no credits, no tokens, or any other consumable usage limits. Just my GPU, RAM, and pure internet", with RAM helping the GPU.

- **One switch (`lib/local-tools.ts`):** `paidApisAllowed()` is true only with `LOCAL_TOOLS_PAID_APIS=1`. Off by default, so a stray `OPENAI_API_KEY` or ElevenLabs key never gets used by these tools.
- **Clipper:** the OpenAI edit plan only in paid mode; otherwise the free heuristic (already the no-key path). Transcription stays faster-whisper on this PC.
- **Movie creator:** in local-only mode the shot models are Local GPU (Wan 2.1 1.3B) alone (`availableShotModels(rules, localOnly)`, also enforced on POST), the scene plan is the heuristic, narration is Piper on this PC (`scripts/movies/tts.py`, `lib/movies/local-audio.ts`: voices are `<name>.onnx` + `.onnx.json` in `LOCAL_TTS_VOICES_DIR`, default `<dataDir>/voices`; Python `LOCAL_TTS_PYTHON`, default `LOCAL_CLIPPER_PYTHON`), and music is a file the owner puts in `<dataDir>/music` (picked by plain file name, no paths). Jobs record `audioSource: "local"` and `musicFile`, so a paid-mode switch later never re-routes an existing job. Music defaults off. The local disclaimer replaces the provider-billing one.
- **Voices installed:** Kristin, John, Cori (LibriVox, public domain) and Joe (CC0) from rhasspy/piper-voices; the Ryan, HiFi Captain (CC BY-NC-SA) and Lessac (Blizzard research terms) voices are avoided because they are not cleared for commercial use.
- **RAM assist:** ComfyUI runs with its own memory management: models that do not fit the 8 GB of VRAM are partly kept in system RAM and streamed to the GPU (docs/local-gpu.md §11 has the launch line). faster-whisper falls back to the CPU when CUDA is unavailable.
- **Not consumable:** Local GPU jobs run one at a time because one GPU renders one job; that is a hardware queue, not a usage limit. No credits, ledger rows or rate limits apply to the renders.
- **Status:** Decided and built.

### 13.45 Plan prices under Higgsfield, country prices, hardware tiers

**Date:** 2026-10-26. The owner: prices "cheaper but we still make profit", regional prices that lower-income countries can afford "but we don't lose on profit", the Philippines at about ₱500, and the local tools on PCs without a GPU.

- **Plans (lib/billing/plans.ts), tier for tier against Higgsfield's live page (2026-10-26: Basic $9, Pro $29 or $23/mo yearly, Max $79 or $59/mo yearly):** Starter $8.99 (900 credits), Plus $26.99 (2,780), Ultra $71.99 (7,630); yearly stays 20% off. Credits were scaled with the price, so each credit sells for what it did (Ultra yearly, the cheapest credit, is $691.10 for 91,560: $0.007548, as before) and every model keeps its margin.
- **No crossed-out competitor price.** The owner asked for "$12" struck through next to $9.99. Higgsfield has no $12 plan, a struck-through price reads as our own former price, and per image our credits buy less than Higgsfield's on floor-bound models (Higgsfield sells Nano Banana Pro below Google's API price). Comparisons, if any, name Higgsfield, its plan and the date, and compare like for like.
- **Country prices (lib/billing/regional.ts):** Paddle `unit_price_overrides` per price, written by `pnpm paddle:catalog` (new prices on create, existing ones synced). UK GBP, Eurozone EUR, Australia AUD, Canada CAD, India INR, Brazil BRL; the Philippines (Paddle has no PHP) and Türkiye (lira unconfirmed) in USD. The Philippines: Starter USD 8.49 ≈ ₱500. Every other country pays the US price. Factors and reference rates are provisional.
- **No-loss guard:** a regional price is dropped when it would sell a credit below `cheapestUsdPerCredit()` at the reference rate, so discounts land on monthly plans and packs, never on the cheapest credit; prices without credits (local tools) are always eligible.
- **Eligibility:** Paddle picks the country from the buyer's location and billing details at checkout. No ID upload for regional prices: it would add a KYC vendor and sensitive personal data for a few dollars, and Paddle already ties the price to the billing country.
- **Hardware tiers (lib/local-gpu/hardware.ts):** `nvidia-smi` + RAM + CPU threads → `cpu` (no NVIDIA GPU), `low` (< 6 GB VRAM), `standard` (6–11 GB), `high` (≥ 12 GB), with ComfyUI flags (`--cpu` or dynamic VRAM + async offload; `--cache-ram` keeps a quarter of RAM, 2–8 GB, free), the whisper device and model (`medium` on high), and the clip encoder (NVENC, falling back to libx264 when it fails). The three tools show the PC and a plain speed note; CPU-only PCs work, with "several minutes per image, video only practical overnight".
- **Status:** Decided and built; prices provisional until the owner confirms.

### 13.46 Domain artifixstudio.com; Discord support with an email fallback

**Date:** 2026-10-26. artifix.ai was never registered and artifix.com has been taken (parked) since 2009; the owner picked **artifixstudio.com** (not yet bought).

- `PRODUCTION_URL` (fallback when `APP_URL` is unset), the sender default `login@artifixstudio.com` and the support default `support@artifixstudio.com` (free forwarding to Gmail with Cloudflare Email Routing once the domain exists).
- **Support:** `NEXT_PUBLIC_SUPPORT_DISCORD` (a discord.gg invite) shows "our Discord" first, wherever support is offered (`components/support-contact.tsx`), with the email as the fallback Paddle's website review and privacy requests expect. WhatsApp was considered and dropped: the owner's number is also an admin recovery number and stays private.
- **Status:** Decided and built; the domain and the Discord invite are owner actions.

### 13.47 Quality pass for the local tools: Wan 2.2 720p, RealVisXL, guides, no default watermark

**Date:** 2026-10-26. The owner found the local results weak and watermarked, and the tools hard to use.

- **Video:** Wan 2.2 TI2V 5B (Apache-2.0) as `wan22-t2v` / `wan22-i2v` (1280×704 or 704×1280, 24 fps, 121 frames ≈ 5 s, ComfyUI's built-in `Wan22ImageToVideoLatent`, the Wan 2.2 VAE, the same umt5 encoder). Long-form takes `family: "wan22"`; the movie creator lists "Local GPU (Wan 2.2 5B, 720p, best quality)" first, with 16:9 and 9:16. Estimates: 10 min per Wan 2.1 shot (measured), about 20 for Wan 2.2.
- **Images:** RealVisXL V5.0 (OpenRAIL++) as a photoreal checkpoint in the Model menu; Real-ESRGAN x4plus (BSD) for upscaling.
- **Watermark:** the visible corner label is off by default (optional checkbox); every output keeps the AI-generated metadata.
- **Guides:** a "How to … (start here)" panel on each tool (`components/admin/tool-guide.tsx`, text in `tool-guides.ts`): steps, settings for good results, tips and copyable example prompts.
- **Limits, stated plainly:** an 8 GB card cannot match cloud models such as Seedance 2.5 (1080p, ~30 s, native sound); the local tools sell as free and unlimited at good quality, the website's cloud models as the top-quality option.
- **Status:** Decided and built; the Wan 2.2 and RealVisXL runs are verified once their downloads finish.

### 13.48 Free-tier launch: S3-compatible storage and Google sign-in

**Date:** 2026-10-26. The owner has no budget for a domain or a paid store yet; the site launches on free tiers (Vercel Hobby, MongoDB Atlas M0).

- **Storage:** `R2_ENDPOINT` (+ `R2_REGION`) points the R2 driver at any S3-compatible store, e.g. Backblaze B2 (10 GB free, no card); it stands in for `R2_ACCOUNT_ID` (a new `alternatives` rule in the feature specs), is https-only in production, and the CSP allows its origin for uploads.
- **Sign-in:** "Continue with Google" (Auth.js Google provider) when `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` are set; it stands in for `AUTH_RESEND_KEY`, so production boots without an email domain. The magic-link provider is only registered when email can be sent. Google needs the same 18+ / Terms / Privacy consent: `signInWithGoogle` sets a 10-minute httpOnly cookie that `callbacks.signIn` requires. Accounts link by verified email. The forms read `NEXT_PUBLIC_AUTH_GOOGLE=1` and `NEXT_PUBLIC_AUTH_EMAIL=0`.
- **Admin 2FA is unchanged:** any sign-in method still waits for the authenticator code.
- **Status:** Decided and built.

### 13.49 Private bucket served through `/media`

- **Why:** Backblaze B2 only allows public buckets after a payment history or a $1 fee; the owner chose a free private bucket.
- **How:** set `R2_PUBLIC_BASE_URL={APP_URL}/media`. Stored URLs then point at our `/media/{key}` route, which (with the S3 driver active) answers a 302 to a signed GET URL valid for 1 hour; the redirect is cacheable for 50 minutes. Bytes and range requests go straight to the bucket, so Vercel bandwidth stays small. Keys carry random ids, so this is as public as a public bucket; ownership checks (`isOwnedUrl`) work unchanged because they compare against `R2_PUBLIC_BASE_URL`.
- **Status:** Decided and built.

### 13.50 Quality first in the local engine

- **Owner's rule:** quality and consistency come before speed. A low-spec PC may take an hour or more; it must still produce the same image or video. Better hardware (more RAM or VRAM) only makes jobs faster.
- **What changed:**
  - Hardware tiers (`lib/local-gpu/hardware.ts`) only change memory flags (dynamic VRAM, offload, reserve, `--cpu`); they no longer pick a smaller model.
  - The clipper uses faster-whisper `large-v3` on every tier.
  - The SDXL hires pass always upscales 1.5x and resamples with the full step count; FaceDetailer uses the full step count.
  - Wan 2.2 defaults to 50 steps (the TI2V-5B reference).
  - The movie creator offers only Wan 2.2 (720p) for local shots; the 480p Wan 2.1 shot is no longer listed. Estimates use about 35 minutes per shot on an RTX 4060.
- **Status:** Decided and built.

### 13.51 Database setup runs in the production build

- **Why:** the Vercel Atlas integration stores `MONGODB_URI` as a sensitive value that cannot be pulled, so no trusted machine has it. Production builds already receive it.
- **What:** `vercel.json` runs `pnpm db:init && pnpm db:seed:pricing && pnpm db:seed:presets` before `pnpm build` only when `VERCEL_ENV=production`. All three are idempotent. Preview builds never touch the production database. Supersedes the manual step in docs/deploy.md step 4.
- **Admin 2FA bootstrap stays manual** (decision 13.37): it needs a database login on a trusted machine, which the owner creates or approves.
- **Status:** Decided and built.

### 13.52 1080p video through an Artifix ComfyUI node

- **Why:** the owner wants 1080p videos (quality first, 13.50). Wan 2.2 renders 1280x704; ComfyUI's built-in "Upscale Image (using Model)" would hold every 4x frame at once (about 21 GB of RAM for 121 frames).
- **What:** `comfyui/artifix_nodes` adds `ArtifixUpscaleFrames`: Real-ESRGAN x4 on one frame at a time (the same `tiled_scale` call as the built-in node, smaller tiles when VRAM runs out), then Lanczos straight to a 1920 px long side (1920x1056). Both Wan 2.2 workflows insert it before `VHS_VideoCombine` by default (`upscale1080`, off with `upscale1080: false`); `requiredNodes` lists it, so a ComfyUI without the folder gets a setup message. Long-form allows 240 clips (about 20 minutes).
- **Install:** copy `comfyui/artifix_nodes` into `ComfyUI/custom_nodes/` and restart ComfyUI (docs/local-gpu.md).
- **Status:** Decided and built.

### 13.53 MiniMax H3 in the local engine, ready before the hardware is

- **Owner's ask:** build MiniMax H3 now, so it works (and gets faster) once the PC is upgraded; quality first (13.50).
- **Source:** ComfyUI 0.42.1 ships MiniMax H3 nodes (`MiniMaxH3ImageToVideo` and others) and the official local templates `video_minimax_h3_t2v` / `video_minimax_h3_i2v` (comfyui_workflow_templates 0.11.89). Model files from huggingface.co/Comfy-Org/MiniMax-H3. Our API templates (`lib/local-gpu/templates/minimax-h3-*.json`) follow the official graph: UNETLoader (pruned int8, 21 GB), CLIPLoader type `minimax` (Qwen3-VL-32B NVFP4, 15.7 GB), video and audio VAEs, `res_multistep` / `simple`, 20 steps without the turbo LoRA, BasicGuider; sound is kept (VAEDecodeAudio into VHS_VideoCombine) and frames get the 1080p upscale (13.52). ComfyUI validated both graphs; only the not-yet-downloaded files were reported.
- **Rules:** 1344×768 default (32 px steps, max 1344), 124 frames at 24 fps (~5 s) on the model's 17k+5 grid up to 362 (~15 s). Long-form can chain H3 clips (family `h3`; the studio's long-form now defaults to Wan 2.2 and offers H3 and Wan 2.1).
- **Setup message:** `missingFiles` lists the four files with folders, URLs and sizes (about 40 GB) until ComfyUI sees them.
- **Hardware:** the files exceed 8 GB VRAM + 16 GB RAM, so ComfyUI streams weights from disk: very slow, same result. More RAM (64 GB) or a 24–32 GB GPU makes it practical.
- **License:** MiniMax H3 Community License: not for use in the EU, UK, US or South Korea; show "MiniMax H3" (the workflow labels do). The customer installer must keep H3 off for those regions.
- **Status:** Built; not run end to end (model files not downloaded).

### 13.54 AI OFM pipeline: photo → same person → video

- **Why:** text-to-video with the 5B model looked bad (owner review). Platforms lock a character's identity once, make stills from it, then animate the stills (research notes in docs/status.md).
- **What (all Apache-2.0, ComfyUI official local templates, comfyui_workflow_templates 0.11.89):**
  - `z-image`: Z-Image base for the hero photo (25 steps, CFG 4, res_multistep, shift 3, 896×1152) plus our hires pass.
  - `qwen-edit`: Qwen-Image-Edit-2511 puts the same person from the hero photo into new scenes and outfits (40 steps, CFG 4, euler, shift 3.1, CFGNorm; no Lightning LoRA).
  - `wan22-14b-i2v`: Wan 2.2 14B image to video, high-noise expert for the first half of 40 steps and low-noise for the rest (shift 5, CFG 3.5, 720×1280, 81 frames at 16 fps), then the 1080p upscale.
- `missingFiles` names each model file to download. All three graphs passed ComfyUI's validation except for files still downloading.
- **Status:** Built; end-to-end runs wait for the downloads.

### 13.55 Local prompt assistant

- **What:** a chat panel in the Local GPU studio that explains the tools and writes `photo`, `edit` and `video` prompts, reusing the chosen Character's identity description word for word. It runs in Ollama on the owner's PC (no API tokens), default `qwen3-vl:8b` (Apache-2.0, sees attached photos to draft a character sheet); `LOCAL_AI_URL` / `LOCAL_AI_MODEL` override. `keep_alive` 2 minutes frees VRAM for ComfyUI.
- **Access:** the Local GPU gate (admin with 2FA, never in production); same-origin POST, admin rate limit.
- **Rules in its instructions:** fictional adults who look 21+, no real people without written consent, no explicit content.
- **Status:** Built.

### 13.56 Edited shorts in the clipper ($0, local)

- **Why:** the owner clips for Whop campaigns, which need edited shorts, not straight cuts. Modelled on an "AI editor" that drives FFmpeg from a written editing recipe; here the recipe is code, so no AI agent or paid model is needed.
- **What (`lib/clipper/shorts.ts`, render style `short`):** the most gripping later line plays first as a hook; pauses over 0.45 s are cut; the hook and every other cut punch in (1.15× / 1.1×); layout `blur` (whole frame over a blurred copy, the default) or `crop` (centre 9:16); an Impact title at the top; word captions retimed to the edit; a progress bar; loudness at -14 LUFS. Every segment is scaled to one exact frame size so concat never fails on rounding.
- **Measured:** the 1:44 4K60 MW4 clip → 3 shorts (15, 28 and 13 s, 1080×1920 at 60 fps) in 2 min 40 s including transcription.
- **Status:** Built and verified end to end.

### 13.57 Shorts with tones, transitions, music and a best-moments cut

- **Owner's ask:** music, effects and transitions, and a smart ~1-minute short when a video has no single highlight; built into our own tool (not a CapCut workaround, which would break CapCut's terms).
- **Tones** (`TONES`, auto-matched per moment by `toneFor`): hype (smoothleft slides, white flash on cuts, saturated grade, phonk), funny (hard cuts, 1.22× punch-ins), emotional (dissolves, soft desaturated grade with vignette, piano), cinematic (fades through black, contrast and vignette). Transitions are chained `xfade` / `acrossfade`; captions and the progress bar use the shortened timeline (`overlapFor`, `editedDuration`).
- **Best moments** (`planBestOf`, offered as clip `best` on every video of 40 s or more): every sentence is scored (hook words, loudness, density), loud stretches without speech count as action beats, the best non-overlapping moments fill about 60 s (counting transition overlap), the strongest line opens, the rest plays in story order; quiet videos are filled with the next loudest 3 s stretches.
- **Music** (`lib/clipper/music.ts`): tracks in `<dataDir>/music`, named by mood; the tone picks the mood unless one is chosen; the bed loops at 22 %, fades in and out, ducks under the voice (sidechaincompress), and the mix is normalized to -14 LUFS. The library is filled at $0 by ACE-Step 1.5 XL (MIT) through `buildMusicWorkflow` (ComfyUI's official template, instrumental).
- **Memory:** each segment is its own `-ss`/`-t` input; splitting one 4K60 decode ran out of RAM once transitions were added.
- **Measured (MW4 Convenience Store, 1:44 4K60):** best-moments short 58.6 s plus three shorts in about 5 minutes; loudness -13.9 LUFS.
- **Status:** Built and verified; music generation waits for the ACE-Step files (about 20 GB).

### 13.58 Customer installer for the local tools

- **Owner's rule:** customers must get every tool working at full capacity; a smaller download is fine only if nothing is missed.
- **What:** `installer/ArtifixSetup.cmd` → `ArtifixSetup.ps1` (Windows PowerShell 5.1) reads `installer/manifest.json` (40 parts: ComfyUI 0.42.1 portable, VideoHelperSuite and Artifix nodes, FFmpeg, Python 3.12.10 from the official NuGet package, the clipper environment and faster-whisper large-v3, Piper voices, Ollama with qwen3-vl:8b, Z-Image, Qwen Image Edit 2511, Wan 2.2 14B and 5B, RealVisXL, Real-ESRGAN, ACE-Step 1.5 XL, AI Toolkit with torch 2.13 cu130; MiniMax H3 with `-WithH3`). About 147 GB (187 GB with H3). The package itself is a 13 KB zip (`node scripts/build-installer.mjs`).
- **Guarantees:** an intro lists every tool, what it is for and its size, then needs "I AGREE"; free disk is checked first (files already present count as done); every download resumes and must match its exact size (an overshoot restarts the file); `-CacheDir` links model files already on the PC; the run ends with real checks (every model file, FFmpeg, faster-whisper on CUDA, Piper, Ollama with its model, AI Toolkit with CUDA, and a ComfyUI start that must list every node and model) and says READY only when all pass; re-running repairs.
- **Still to build:** the customer edition of the app (sign in with an Artifix account, local tools without admin) so the installer can add the app and a desktop shortcut.
- **Status:** Built; the end-to-end test run waits for the owner (the script needs a per-run execution-policy bypass, which the owner starts).

### 13.59 Wan 2.2 14B Lightning and memory limits on 16 GB machines

- **Measured:** full-quality Wan 2.2 14B (40 steps, 720×1280) on an RTX 4060 8 GB with 16 GB RAM ran at about 52 minutes per step, about 1.5 days for a 5 s clip: each 14 GB expert streams from disk. Running Qwen Image Edit while the clipper decoded 4K video exhausted RAM (Windows error 1450, "insufficient system resources").
- **What:** `wan22-14b-i2v-lightning`, the official template's lightx2v 4-step LoRA on both experts (strength 1, 4 steps, CFG 1, experts swap after step 2), next to the full 40-step workflow; both get the 1080p upscale. The installer manifest includes the two LoRAs (1.2 GB each).
- **Owner's choice:** Lightning for everyday clips (hours), full quality overnight, and 32–64 GB of RAM when funds allow (the models then stay in memory). Heavy jobs should not run at the same time on a 16 GB PC.
- **Status:** Built; tested in code and against ComfyUI's validation.

### 13.60 Batch production, LoRA compatibility, output checks

- **Batch** (`kind: "batch"`, studio panel "Batch production (overnight)"): each prompt line × 1–20 variations (max 50 items), each step with its own seed (base + i·7919), one GPU job at a time. A failed variation is marked with its error and skipped; the job ends "done" or "failed: N of M variations failed", and retry redoes only failed or canceled variations, keeping finished files. Needs 5 GB free on the output drive.
- **LoRA compatibility:** `WORKFLOW_FAMILY` and `loraFamily` (file-name tokens; trained LoRAs are named `<character>_zimage_v<n>`). A known mismatch is refused with the way forward (a Z-Image LoRA → make the photo with Z-Image, then animate it with Wan 2.2 14B); unknown names are allowed.
- **Output integrity:** every saved file must be a real PNG (signature) or MP4 (`ftyp`), or the step fails.
- **Fix:** the studio's negative-prompt box defaulted to a generic line that replaced each model's tuned negative (RealVisXL's realism negative included); it now shows the selected workflow's own negative.
- **Assistant:** knows Lightning, batches and character LoRAs, and returns a `batch` block (one prompt per line) to paste into the panel.
- **Scope:** fictional adults, non-explicit content (owner request for explicit generation declined, decisions log 2026-10-26).
- **Status:** Built and tested (mock ComfyUI); a real Lightning render follows the LoRA training.

### 13.61 Pro edit: filler cuts, zoom punches, whooshes, 4K proxies

- **Owner's ask:** shorts that match a professional editor for Whop clipping, up to 10 per video.
- **What:** filler words ("um", "uh", "like", "you know") are cut out of each segment; key words (numbers, superlatives, exclamations) get a short zoom punch in the hype and funny tones; every cut gets a whoosh except in the emotional tone; a "best of" clip (`best`) splices the strongest lines into about a minute even when the video has no single highlight. The active caption word pops and key words are coloured.
- **4K sources:** each segment is first cut to a 1080p CRF 12 proxy, one at a time, then the edit runs on the proxies. Decoding a 4K source once per transition ran out of memory.
- **Whoosh track:** synthesized in Node (`sfxTrackWav`: seeded band-passed noise, 0.4 s, 0.15 s before each cut) and mixed in as one WAV input. Built inside the edit graph it deadlocked FFmpeg (found by bisecting the graph); as a separate FFmpeg graph it ran at 0.15x speed.
- **Status:** Built and tested; a 2-clip real render (c1 + best) is the owner's quality check.

### 13.62 Shorts the owner would post: headline, hard cuts, focus layout, quiet whooshes

- **Owner's review of the 13.61 render:** a line of dialogue stayed at the top for the whole short (cut off mid-sentence), whooshes were too loud and on every cut, and it did not look like a paid editor's work. Target length for now: 10-20 s.
- **Headline:** written by the local AI (Ollama, `lib/clipper/headline.ts`): 3-6 words that tease the moment and never repeat dialogue. Shown for the first 3 s (fade in 0.15 s, out 0.3 s), centred in the band above the picture, lines centred. Without the local AI the short has no headline (an AI planner's title is used when there is one).
- **Cuts:** hard jump cuts for every tone except cinematic (a 0.3 s dip to black). The crossfade showed two frames at once; white flashes on every cut looked cheap.
- **Cold open:** only when the line starts 6 s or more after the first word and scores higher than the clip's own opening line. A 15 s short no longer replays its second sentence.
- **Whooshes:** about 12 dB quieter, softer (400 Hz-3.5 kHz, eased swell), only on scene changes (a jump of more than 3 s in the source, at most one per 4 s, none in the first second). Jump cuts that drop a pause stay silent.
- **Layout:** new default "focus": a centre square at 1080×1080 over the blurred frame (the old "blur" layout showed the game at 1080×608). "blur" and "crop" remain.
- **Best of:** its length follows the job's longest clip (15-60 s). Up to 30 s it uses about one moment per 4 s, each at least 2 s. A 10-20 s best-of of unrelated lines still reads choppy; single-moment clips are the better 10-20 s product.
- **Status:** Built and tested; a 16 s render of the Call of Duty test clip went to the owner for review.

### 13.63 Pricing: real Paddle fees, a 15% floor margin, purchasing-power country prices

- **Owner's call:** the owner handed pricing decisions to the build ("decide what's best"), asked for honest-but-strong marketing on the plan cards, and for prices that help low purchasing-power countries, unless that hurts the margins a lot.
- **Measured (49 priced models):** 40 are floor-bound, 5 at the 30%-under target, 4 at the markup. With Paddle's 5% + 50¢ instead of the assumed 3.5%, the worst case (Ultra annual through an affiliate) kept about 3% over the API cost. A Starter customer buying directly keeps about 60%. For 16 of the 21 models with a Higgsfield consumer reference, our price is already above Higgsfield's own (median 1.38×): Higgsfield's app sells below its API. Artifix competes on the bundle (every model in one studio, the free local tools), not on price; the site makes no "cheaper than Higgsfield" claim.
- **Fees:** `PRICING_POLICY.paymentFeeRate` 0.05 + `paymentFeeFixedUsd` 0.5 replace `cardFeeRate`. `worstNetUsdPerCredit` is the lowest `netUsdPerCredit` over every offer (each plan and interval, each pack on each plan), each bought through an affiliate.
- **Margin:** `minMargin` 0.15 (was 0.05). The floor goes from 178.7 to about 199 credits per API dollar; floor-bound runs cost about 9% more. Wan 3.0 Prime moves from the target to the floor.
- **Plan prices unchanged:** $8.99 / $26.99 / $71.99 a month, 20% off annual, packs $10 / $25 / $50. They already end in .99, and new amounts would need new Paddle prices. `BILLING_AMOUNTS_PROVISIONAL` is now false.
- **Marketing (honest anchors only):** annual is the default view with the real monthly price struck through, "20% OFF" badges and "Save $X a year". The monthly view now offers "Save $X with annual", which switches the view. No invented "was" prices: a struck-through price that was never charged breaks FTC and EU price-indication rules and Paddle's terms.
- **Country prices (13.45):** each country's `factor` is the discount it should get. Each plan and pack then gets the deepest rounded price at or below it whose credits, net of an affiliate's cut and Paddle's fee, still bring in at least the worst US credit. So country prices never lower the floor. New regions: "Emerging markets" (20 lower-income countries, USD, 20% target) and "Middle-income markets" (MX, MY, TH, ZA, 10%). The Philippines goes from 5% to 20% target: Starter $7.49 (was $8.49), Plus $21.99, Ultra $58.49, packs $8.49 / $39.99. The annual plans stay near the US price, since they already are the cheapest credit. Local currencies (GBP, EUR, AUD, CAD) keep a local price even at or above the US one. Pushed to the Paddle sandbox (`pnpm paddle:catalog`); the live account gets the same overrides when it is verified.
- **Status:** Built, tested, pushed to sandbox.

### 13.64 Link pages (link-in-bio) with an 18+ gate and AI label

- **Owner's ask:** the owner runs fictional AI characters on Instagram, which refuses adult links. The Story says "Chat me" and the bio links to a page made with Artifix that leads on to the chat site.
- **What:** signed-in users make one or more link pages at `/link-pages` (list and create) and `/link-pages/[id]` (editor with a live preview, Copy link, Open page, Delete). A page has a slug, a display name (≤ 40), a bio (≤ 300), an avatar picked from the owner's own image outputs or uploads, up to 8 buttons (label ≤ 40, URL) and two toggles: `adult` (18+ gate, on by default) and `aiCharacter` ("AI-generated character" label, on by default). Account menu entry "Link pages" (`ACCOUNT_LINKS`); `/link-pages` is a protected prefix in proxy.ts.
- **Public page:** `/l/[slug]` (`app/l/`, outside both route groups, its own dark mobile-first shell, no site header or footer). Adult pages show "This page links to content for adults (18+). Are you 18 or older?" before anything else; the yes is kept per slug in sessionStorage (read only in the browser, every access guarded); "Leave" goes back and shows an adults-only notice. Adult pages carry `robots: noindex, nofollow`. The AI label is a visible badge under the name. Unknown or disabled pages are a 404. Footer: "Made with Artifix".
- **Rules (no cloaking):** buttons are plain `<a href>` links to the real destination (`target="_blank" rel="noopener noreferrer"`), each showing its domain ("fanvue.com" for https://www.fanvue.com/maya; international names in xn-- form). Only absolute `https://` URLs with a public host name are accepted, at most 500 characters in their normalized form; `javascript:`, `data:`, `http:`, user names or passwords in the URL, spaces and control characters are refused. Slugs are 3–30 characters of `a-z`, `0-9` and inner hyphens, unique across all users (unique index), and reserved words (admin, api, login, l, account, pricing, legal, assets, our route names, staff-like names) are refused. The pure rules are `lib/link-pages/validate.ts`; the server checks them again, and `linkPageSchema` enforces them on the stored document.
- **Server:** collection `link_pages` (indexes `slug_unique`, `user_updated`, `admin_recent`). `lib/link-pages/actions.ts` (list, create, update, delete) checks the session itself and scopes every query by `userId`; another user's page is "Link page not found." Creation is limited to 10 an hour and 20 pages per account; edits and deletes to 60 a minute (`rate_limits`). A new avatar must match one of the owner's completed, not deleted image outputs or complete image uploads.
- **Moderation:** `/admin/link-pages` (admins and support) lists pages newest first with the domains they lead to; Disable sets `disabled` (the page answers 404, the owner sees a notice and cannot lift it), Enable removes it (`setLinkPageDisabled`, audited).
- **Status:** Built; unit tests (`tests/link-pages.test.mjs`), MongoDB-backed ownership tests (`tests/link-pages-owned.test.mjs`) and the admin test pass. The owner should check that each destination site's own terms allow traffic from such pages.

### 13.65 Local video production: LoRA architecture, Wan 14B text to video, live progress

- **Brief:** the owner's video extension brief (2026-10-26). Extend the Local GPU studio for text and image to video with the existing LoRA library, batches and real progress, without replacing anything.
- **Found:** LoRAs were matched only by loader type. Wan 1.3B, 5B and 14B, Z-Image, Qwen and H3 all load through UNETLoader, so a wrong-size LoRA silently did nothing. Wan 2.2 14B took character LoRAs on the high-noise expert only. The runner sent every queued job to ComfyUI at once, and a prompt lost in a ComfyUI restart stayed "running" forever. There was no progress, no batch, no Wan 14B text to video, and no way to animate an output.
- **What:** LoRA architecture detection from the safetensors header (tensor shapes, via a read-only `GET /artifix/lora_info` in the Artifix node, else ComfyUI's `/view_metadata`, else the name). Incompatible LoRAs are refused at submit; unverified ones are warned. A sidecar LoRA library holds overrides, trigger words and default strengths, and the files are never written. LoRAs go on both 14B experts. `wan22-14b-t2v` and `wan22-14b-t2v-lightning` follow the official template. Also: motion and camera prompt controls, scene presets, one prompt in ComfyUI at a time (`LOCAL_GPU_MAX_IN_FLIGHT`), lost-prompt detection, readable OOM errors, output integrity (signature + full ffmpeg decode), WebSocket progress, Animate from a generated image (attestation carried), and download/export under unique names (`LOCAL_GPU_EXPORT_DIR`, never overwriting).
- **Merged with 13.60 (2026-10-26):** both were built at once. 13.60's batch production (one job of prompt lines × variations, failed variations skipped) replaced this branch's batch of independent jobs. Its file-name LoRA family check runs after the header-based check here, and its output signature check runs after this branch's byte and decode checks. 13.60's scope line stands.
- **Not done:** no model downloads (the brief needs the owner's approval; Wan 2.2 14B T2V is about 31 GB with Lightning). No real-inference run: this session had no GPU, its network blocked the CUDA/CPU torch install, and it had no model files.
- **Status:** Built; tested in code (mock ComfyUI with WebSocket, real ffmpeg, the Python node) and statically against ComfyUI source and templates 0.11.96. Real inference waits for the owner's PC.

### 13.66 Owner package, default character and long scene videos

- **Owner's ask (2026-10-26):** an installable, encrypted package only the owner can install and use. Every generation should carry the character's LoRA. Videos of 5, 10 or 20 minutes should keep one consistent face, on the owner's own hardware, with quality before speed.
- **What:**
  - `pnpm owner:package --owner <email>`: the app as committed, encrypted with AES-256-GCM (scrypt key from a 12+ character password), plus a standalone `install.mjs`.
  - The installer checks the password and the owner email, refuses unsafe paths, and writes `.data/local-gpu/owner.lock` (owner email + a hash of the machine id). With a lock, Local GPU mode (API and page) admits only that admin account on that PC; a corrupt lock fails closed. `--update` keeps `.env.local` and `.data`.
  - A default character preselected in every form.
  - Long video (scenes): 1–20 minutes from scene lines. Each segment of up to 6 clips (default 3) starts from a fresh keyframe of the character (Qwen Image Edit from a reference photo, or her image LoRA through Z-Image, SDXL or Flux), then continues from last frames.
  - Stitching: seamless cuts inside a segment with the hand-off frame dropped, crossfades between segments, measured clip lengths, chunks of 24 then a final pass, a full decode check.
  - Long jobs retry a failed step twice by themselves; the plan shows time estimates from this PC's measured clip times.
- **Not done:** no test on the owner's PC or with Maya's files (the owner is away and this session cannot reach the PC). The package was built and installed in this container only; Windows `reg` MachineGuid reading is untested. No promise of 1:1 prompt following: open video models do not do that.
- **Status:** Built; tested in code (planner, real ffmpeg stitching including chunks, scene jobs against the mock ComfyUI, auto-retry, lock, package encryption, tamper and owner checks) and in Chromium against the studio UI with a stubbed API.

### 13.67 Owner package unlocked with Google Authenticator

- **Owner's ask (2026-10-26):** install with Google Authenticator instead of a password; reset through the owner email (peterojosh@gmail.com).
- **Why online:** a 6-digit code cannot protect a file offline; anyone with the file could try all million codes. So the site checks the code, as it does at sign-in, and releases the key.
- **What:**
  - Package format v2. Each package has a random id; its key is HMAC-SHA256(`OWNER_PACKAGE_SECRET`, id + owner email). Nothing is stored, and only the owner's account can obtain it.
  - `POST /api/owner-package/unlock` answers `{ key }` for an admin with an enrolled authenticator and a valid code (TOTP accepted once, shared with sign-in, or a recovery code once; `verifyAuthenticatorCode`).
  - Limits: 5 attempts per package per 15 minutes, 20 per IP per hour. Refusals all read the same, and each unlock and wrong code is a security event emailed to `OWNER_RECOVERY_EMAIL`.
  - The route is 404 without the secret. It is the one route handler without a session: the authenticator code is the credential.
  - `pnpm owner:package` defaults to v2 (secret + `APP_URL` from `.env.local`); `--password` keeps 13.66's offline password mode, and the installer opens both.
- **Reset:** a lost authenticator is reset through the existing admin 2FA recovery (recovery codes, SMS reset, operator reset; all reported to the owner email). The new authenticator unlocks existing packages, since the site checks whichever is enrolled.
- **Status:** Built. The route and installer are tested together over HTTP with stubbed storage. The database-backed code check is in `tests/two-factor.test.mjs`; it skips in this sandbox because the MongoDB binary download is blocked. Live use needs `OWNER_PACKAGE_SECRET` on Vercel and a redeploy.

### 13.68 Train a character LoRA from uploaded photos

- **Owner's ask (2026-10-26):** train the LoRA from uploaded images instead of prompting, to make it easier to use.
- **What:** a studio panel and `lib/local-gpu/training.ts`.
  - 10–60 photos (PNG/JPEG/WebP, 15 MB each) with the face attestation; names and trigger words pass the minor filter.
  - Dataset `<datasets>/<name>_zimage_v<n>/`: photos plus captions (trigger + class word + what varies, from the local vision model via Ollama when it runs; a failed or filtered caption falls back to the trigger alone).
  - The owner's working AI Toolkit config is copied with only `config.name`, `trigger_word`, `folder_path`, `steps` (100 per photo, 1,500–3,000, the playbook's rule) and the sample prompts changed. A template without exactly one of each is refused, so no trainer setting is guessed.
  - AI Toolkit runs as a child process with live step parsing, cancel (process tree), retry, and "interrupted" after an Artifix restart. ComfyUI's memory is freed first, and the Local GPU runner starts no new step while training runs.
  - Install copies a checkpoint into `LOCAL_LORA_DIR` with `COPYFILE_EXCL` and inspects it in the LoRA library.
- **Status:** Built; tested against a stand-in `run.py` (ok, slow + cancel, out of memory + retry, restart) and through the route. A real training run waits for the owner's PC.

### 13.69 Smooth motion: RIFE frame interpolation on video

- **Owner's ask (2026-10-26):** sharper, smoother video exports. The 1080p upscale has existed since 13.52, so this adds the smoothing.
- **What:** an optional **Smooth motion** box on every video form (single, batch, long-form, scenes).
  - It inserts ComfyUI-Frame-Interpolation's `RIFE VFI` in front of `VHS_VideoCombine`, after `ArtifixUpscaleFrames`. ESRGAN runs on the real frames only, and the in-between frames come from upscaled ones.
  - The multiplier is fixed at 2, the encoder's `frame_rate` is doubled (16 → 32 fps on Wan 14B), and the length is unchanged. `outputFps` gives scene stitching the doubled rate.
  - The node's inputs come from `/object_info` on every submission (`smoothInputs`), because the pack adds required inputs between versions (`dtype`, `torch_compile`, `batch_size`). Preferred values are rife49, fast mode off, ensemble on, scale 1; any other input keeps the node's own default.
  - A node that wants an unknown link is treated as not installed. Stored inputs are re-validated (`cleanSmooth`) and only apply to video workflows, never to scene keyframes.
  - Optional: it is not in `requiredNodes`. A form asking for it without the pack is refused with the install link, and the box is ticked by default only when the pack is installed.
- **Status:** Built. Tested with the pack's current input list in the mock ComfyUI, plus an older shape: graph wiring, the route, and a scenes video stitched at 48 fps (ffprobe). A real RIFE run waits for the owner's PC.

### 13.70 Voice creator and talking video, local (Qwen3-TTS, Wan 2.2 S2V)

- **Owner's ask:** give the AI character a voice that does not sound robotic, and lip-synced talking video, on the owner's PC (free, no per-line cost). Wan 3.0 is not in the local engine: Alibaba has not published its weights (its model page reportedly says "Open Source: No"); it stays available on the site through Higgsfield.
- **Models (all Apache-2.0, verified on the Hugging Face model cards 2026-10-27):** Qwen3-TTS 12Hz 1.7B VoiceDesign (4.52 GB) designs a voice from a written description; Qwen3-TTS 12Hz 1.7B Base (4.54 GB) speaks new lines in it, cloning from the saved sample (Qwen's README "voice design then clone" workflow for a consistent character voice); the 12 Hz tokenizer (0.68 GB). Wan 2.2 S2V 14B fp8 (16.39 GB) and wav2vec2 large English fp16 (0.63 GB) for talking video.
- **What:** a "Voice creator" panel under the Local GPU studio (same gate: admin with 2FA, never in production). 1) Design: a description and a sample line give three takes (seeds 1000 + i·7919); one is saved as the voice. 2) Speak: any line in a saved voice, finished either "phone" (120 Hz-9 kHz, light compressor, brown-noise room tone at a very low level, -16 LUFS) or "clean" (-16 LUFS). 3) Talking video: a photo (with the face attestation) and the spoken line go to ComfyUI as a background job, following the official `video_wan2_2_14B_s2v` template: shift 8, 77-frame chunks at 16 fps (one extend chunk per further 4.8 s, up to 8), the template's frame alignment, 480×832, and quality first (20 steps, CFG 6, uni_pc, no Lightning LoRA). VHS writes the MP4 with the voice as its audio.
- **Code:** `scripts/voice/artifix_voice.py` (the engine, its own Python environment at `LOCAL_VOICE_DIR\venv` so it never touches the training environment), `lib/local-voice/voice.ts` (settings, rules, store, finishing), `lib/local-voice/talking.ts` (the S2V graph), `app/api/admin/voice/route.ts`, `components/admin/voice-studio.tsx`. Setting: `LOCAL_VOICE_DIR`.
- **Rules:** descriptions, lines and scenes pass the minor filter; only voices designed here, never a real person's voice without written consent; label AI voices where posted.
- **Status:** Built and tested in code (graph, rules, finishing). Not yet run with the real models: the downloads and the environment were in progress, and the GPU was training Maya's LoRA.

### 13.71 ComfyUI restore points (engine stability)

- **Owner's ask:** the engine must stay editable (models and add-ons added by hand) yet stable: a bad change must be undoable without breaking the whole engine.
- **What:** `scripts/engine/restore-points.mjs` with `snapshot [label]`, `list`, `check` and `restore [id]`, and a Desktop menu ("Artifix Engine Restore Points.cmd"). A restore point is ComfyUI's `custom_nodes` folder, the embedded Python's exact packages (`pip freeze --all`) and its settings (`user/default`), in `C:\Users\josia\AI\engine-restore-points` (newest 12 kept). Model files are never copied or changed.
- **Restore:** refuses while ComfyUI runs; saves the current state as its own restore point first (so a restore is undoable), swaps `custom_nodes` back, reinstalls only packages whose version differs (`--no-deps`) and removes packages added since (never pip, setuptools or wheel).
- **Check:** PyTorch sees the GPU, ComfyUI answers, and the ten nodes the studio needs exist (UNETLoader … ArtifixUpscaleFrames).
- **Status:** Tested on the owner's PC 2026-10-27: baseline snapshot (544 KB), a full restore with ComfyUI stopped, restart and a passing check.

### 13.72 "Why creators choose Artifix" on the pricing page; direct-provider audit

- **Owner's ask:** make Artifix a better alternative to Higgsfield without hurting profits, and easier to promote.
- **Finding (13.63):** Higgsfield's consumer app sells most models below its own API price, which Artifix pays. Artifix therefore never claims to be cheaper than Higgsfield. It wins on cheaper supply (direct providers, own GPUs) and on what creators get around the models.
- **What:** `components/billing/why-artifix.tsx` on /pricing, above the FAQ: every top model in one account, credits back on failed or blocked runs, packs that never expire, local prices by country, link pages for creators, and the affiliate program. Every line is true on the site today.
- **Next:** a per-model audit of direct provider prices (Kling, BytePlus Seedance, Alibaba Wan and Qwen, MiniMax, LTX, PixVerse, xAI, Ideogram, Recraft) against Higgsfield's API cost, to move each model to its cheapest verified source once the owner has an account and key there.

### 13.73 Artifix MCP server and personal API keys

- **Owner's ask (2026-10-27):** let customers use Artifix from AI assistants (Claude Code, Claude Desktop, Cursor) through an MCP server, spending their credits exactly like the website.
- **What:**
  - `POST /api/mcp` (`app/api/mcp/route.ts`, `lib/mcp/`): MCP over Streamable HTTP, written by hand (no new dependency), stateless and dual-era, checked against the spec (revision 2026-07-28 and its backward-compatibility rules). Modern requests (2026-07-28) carry `_meta` version and client capabilities, mirrored in `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name`; a mismatch is 400 + `-32020`, an unsupported version 400 + `-32022` with our list, an unknown method 404 + `-32601`; `server/discover` answers; results carry `resultType: "complete"` and our serverInfo. Legacy clients (2025-03-26, 2025-06-18, 2025-11-25) get `initialize` (their version when supported, else 2025-11-25; capabilities `{ tools: {} }`, serverInfo `artifix`), `ping`, and batches for 2025-03-26. No `Mcp-Session-Id` is ever minted. Notifications and stray responses: 202, no body. GET and DELETE: 405. Answers are `application/json`, never SSE.
  - Personal API keys (`api_keys`, `lib/api-keys/`, `/account/api-keys`, linked in the account menu): `afx_` + 32 random bytes (base64url). Only the SHA-256 hash (unique index) and a 12-character prefix are stored; the key is shown once with Copy and a "you won't see this again" warning. Name (≤ 40), created, last used (written at most once a minute), revoked (with confirmation; the key stays listed), and an optional monthly credit cap. Up to 10 active keys per user; creation 10/hour, changes 30/minute. Actions check the session and ownership themselves; another user's key reads as not found.
  - Monthly cap: runs started through a key store `apiKeyId` on the generation (`submitForUser`'s new fifth argument `via`, set by server code only; the website passes nothing and is unchanged). The key's spend is the `cost` of its runs this calendar month (UTC), leaving out `failed`, `nsfw` and `canceled` runs (their debit is refunded by `failGeneration`; a settled token run's `cost` is its final charge). A run whose price exceeds what is left is refused with `API_KEY_CAP_REACHED`: checked before the platform is called and again inside the submit transaction under the user lock, so parallel runs cannot overshoot. Admins' waived runs cost 0 and never hit a cap.
  - `/developers` (marketing chrome, footer link "AI assistants (MCP)"): what it is, how to make a key, and setup for Claude Code (`claude mcp add --transport http artifix <url> --header "Authorization: Bearer …"`, plus a `.mcp.json` with `${ARTIFIX_API_KEY}`), Claude Desktop and claude.ai (Customize → Connectors → Add custom connector, Request headers; noted as not offered on every account) and Cursor (`mcp.json` with `url` and `headers`, `${env:ARTIFIX_API_KEY}`), each from the client's own documentation (2026-10-27). The guide shows `https://artifix-studio.vercel.app/api/mcp` (`lib/mcp/public.ts`).
- **Security:** the Origin header, when present, must be `APP_URL` (else 403, DNS-rebinding guard; CLI clients send none). Every request needs `Authorization: Bearer afx_…`: missing, malformed, unknown or revoked → 401 with `WWW-Authenticate: Bearer`. Lookups are by hash only; well-formed but unknown keys are rate-limited per IP (30/minute). Each key is rate-limited (120 requests/minute, `API_KEY_RATE_LIMITS`), and a generate also counts against the per-user submit limit like the website. Bodies over 256 KB are refused (413). Keys, prompts and bodies are never logged; failures log the error name only. App error codes (-31001 unauthorized, -31003 forbidden, -31029 rate limited) sit outside the JSON-RPC reserved range, as the spec asks.
- **Tools** (deterministic order, JSON Schema inputs, annotations): `list_models` {surface?} (visible, priced models that run from a prompt alone: no required media, no required lookup list; settings are the catalog's own fields of those workflows, a tier/version select limited to the values that route to a text workflow, and the price at defaults), `estimate_cost` {model, settings?, prompt?} (priceFor over the live pricing table; `from` / `up_to` flags), `generate` {model, prompt, settings?, negative_prompt?} (unknown setting keys are refused; `negative_prompt` only where the model has `negativePrompt`; then `submitForUser` with the key; returns the id, status and credits charged, with a hint to poll `get_generation`), `get_generation` {id} and `list_generations` {limit ≤ 20} (the owner's undeleted runs; the same output URLs the studio shows; another user's id reads as not found), `get_balance` {} (both buckets, and the key's cap, spend and remainder). UserErrors (with their code) become `isError: true` results; unknown tools and malformed calls are JSON-RPC `-32602`; anything unexpected is a neutral `isError` message.
- **Status:** Built. `pnpm typecheck`, `pnpm lint` and the tests pass: `tests/mcp.test.mjs` (protocol parsing and eras, initialize negotiation, header checks, error codes, tools/list shape, key format/hash/prefix, cap arithmetic, the text-only catalog) and `tests/mcp-server.test.mjs` over MongoDB with a fake Higgsfield (key actions and ownership, 401 for missing/wrong/revoked keys, 403 for a foreign Origin, initialize/notifications/batches/discover over HTTP, get_balance, list_models/estimate_cost on the seeded prices, generate charged and tagged with the key, another user's key cannot read the run, the cap refusing an over-cap run with nothing charged or sent). Not yet tried with the real clients against the live deployment. v1 is text-only: models that need an uploaded image or video stay on the website.

### 13.74 Status polls nudge the reconciler

- **Date:** 2026-10-28
- **Why:** on Vercel Hobby the reconcile cron runs once a day, so a run whose webhook never arrived stayed "Generating" for hours on the live site.
- **Decision:** `GET /api/generations/status` runs `reconcile()` after the response when any polled run is not terminal, at most once a minute for the whole site (rate-limit scope `generation:reconcile-nudge`). The reconciler keeps its own age thresholds, so young runs are not queried early.
- **Status:** Built and deployed.

### 13.75 Public model pages, sitemap and robots

- **Date:** 2026-10-28
- **Why:** growth through search: people look for models by name ("Seedance 2.5 online").
- **Decision:** `/models` lists every visible model by surface; `/models/[id]` shows the catalog's description and best-for, a "Try" button to `generatorHref`, the honest site-wide reasons (one balance, price shown first, refunds, private library) and related models. Hidden or unverified models 404. `app/sitemap.ts` lists the public pages and model pages; `app/robots.ts` blocks `/api/`, `/account`, `/admin`, `/assets` and `/projects`. Footer link "All models". No prices or competitor claims on these pages.
- **Status:** Built; checked in the browser at desktop and 375 px width.

### 13.76 Maya photos as bundled site art

- **Date:** 2026-10-28
- **Why:** the owner found the site bland and picked three photos of Maya, Artifix's own AI character made on our engine (car selfie, gym mirror, night market). No third-party or template images (13.34 stands).
- **Decision:** the photos ship as WebP (900 px, 50–130 KB) in `public/showcase/` and fill the hero's two image cards (the right one now titled "Lifestyle"; the centre video card waits for a real clip), the sign-up banner and the sign-in image slide through `getSiteMedia`, under any `site_media` document for the same slot. Alt text names Maya as an AI character. Maya's videos are not used.
- **Status:** Built.

### 13.77 Krea 2 Turbo on the local engine

- **Date:** 2026-10-28
- **Why:** the owner asked for Krea 2; its files (`krea2_turbo_fp8_scaled`, `qwen3vl_4b_fp8_scaled`, `qwen_image_vae`) are installed in ComfyUI.
- **Decision:** workflow `krea2` (admin engine only, not the public studio) from Comfy-Org's `image_krea2_turbo_t2i` template: UNET + CLIP type `krea2` + Qwen Image VAE, the prompt's conditioning zeroed as the negative, 8 steps, CFG 1, euler / simple, 896×1152. New LoRA family and architecture "Krea 2" (file names containing "krea"), so a Z-Image LoRA is refused on it. No `REQUIRED_FILES` entry: no download source verified.
- **Status:** Built; a test run on the RTX 4060 made a 896×1152 photo in 51 s. Tests cover the graph and LoRA family.

### 13.78 Cast library (characters, outfits, locations, products), from the SimpliGen review

- **Owner's ask (2026-10-28):** bring every feature of the owner's desktop app SimpliGen (Electron 1.77; Character Studio, a Library of subjects, Video Studio films, presets/packs, flows, prompt engine) into Artifix, with two engines: Higgsfield (premium cloud) and Artifix's own, as the friendly option for lower-income countries. The owner chose **both** own-engine routes: the local engine on the customer's PC (the 13.58 customer edition) and a cheap Artifix-run GPU cloud. First feature: Character Studio + Library.
- **Review:** SimpliGen was read from its unpacked `app.asar` (owner's upload on branch `simpligen-source`). Its features are rebuilt in Artifix's own code over the catalog, not copied: SimpliGen runs models locally through ComfyUI and stores everything in SQLite; Artifix runs on Higgsfield and MongoDB. No secrets were found in it (only a public activation key).
- **What (this step, Higgsfield engine):**
  - `cast_members` (`lib/db/schemas.ts` `castMemberSchema`, index `user_kind_updated`): kind `character | outfit | location | product`, name, description, reference images (≤ 12), and for characters: traits (our own lists, `CHARACTER_TRAITS`) and looks (≤ 12: name, outfit text, an optional outfit from the Cast, ≤ 6 images). At most 200 members per user.
  - `/cast` (top nav "Cast", signed-in, `PROTECTED_PREFIXES`) lists the Cast by kind and adds a member; `/cast/[id]` edits it and runs: a **portrait** or reference image from the details (`basePlane`), a **look** (character images + the outfit's images, `lookPlane`), a **shot** (look images first, then the character's, location, up to 3 products, capped at the model's 10 references, `shotPlane`) and **Make it move** (`movePlane`, start frame). Images run on Nano Banana 2.1 (`nano-banana-2.1`, ≤ 10 references), clips on Kling 3.0 Turbo image-to-video; both are catalog models, so pricing, moderation, ownership of media and the library work as everywhere else. A result's "Add to …" action puts the image on the member or a look; Save stores it.
  - Actions (`lib/cast/actions.ts`) resolve the session, scope by `userId` (another user's member is "not found"), check every newly added image is the user's own completed output or upload (`isOwnedImage`), drop a look's outfit that is not the user's, and clear deleted outfits from looks. Rate limits: 60 new members per hour, 60 edits per minute.
- **Next steps (each its own checkpoint):** 2. Video Studio (films: a clip timeline with cast, last-frame continuity, audio lanes, export; extends the admin movie creator 13.43 to members with credits). 3. Presets / prompt packs (structured prompt templates over catalog models). 4. Flows (chained steps, e.g. portrait → look → shot → clip). 5. The engine choice on every Cast run: **Artifix cloud** (open models on rented GPUs, cheap credits; needs a GPU provider account and a price table) and **Your PC** (the customer edition of the 13.41 local engine with the 13.58 installer; free, no credits). The local and cloud engines reuse `lib/local-gpu` (ComfyUI templates for Z-Image, Qwen Image Edit, Wan 2.2). No engine selector is shown until a second engine works (no inert controls).
- **Status:** Built (step 1). `pnpm typecheck`, `pnpm lint` and `pnpm build` pass; `tests/cast.test.mjs` (validation, prompts, reference caps and every plane resolved against the real catalog) passes; `tests/cast-owned.test.mjs` (cross-user access, image and outfit ownership) skips in this sandbox because the MongoDB binary download is blocked. Not yet tried against live Higgsfield.

### 13.79 Video Studio (films), step 2 of the SimpliGen plan

- **Owner's ask (2026-10-28):** step 2 of 13.78: SimpliGen's Video Studio ("films": a clip timeline with cast and continuity).
- **What:**
  - `films` (`filmSchema`, index `user_updated`): title, aspect (`16:9 | 9:16 | 1:1`), up to 40 clips. A clip has a scene, a motion line, a 3–15 s length, an optional character + look, location and up to 3 products from the user's Cast, "continue from the previous clip", and its frame and video URLs. At most 100 films per user.
  - `/films` (a tab beside Cast; the top nav's Cast item is active on both, signed-in) lists films and starts one; `/films/[id]` edits it. Each clip is two ordinary generations: **Make frame** (`framePlane`: a Cast shot, or a plain scene with the location and products; with continue on, the previous clip's frame is the first reference and the prompt asks for the next moment in the same place) and **Animate** (`clipPlane`: the frame as the start of a Kling 3.0 Turbo clip of the clip's length). New clips copy the previous clip's cast and continue from it.
  - Results go to the selected clip from their card ("Use as clip N's frame / video"), or are picked in the clip's own fields. Clips can be reordered or removed; the preview plays finished clips back to back in the browser.
  - Actions (`lib/films/actions.ts`) resolve the session and scope by `userId` (another user's film is "not found"); every new frame must be the user's own image and every new video the user's own video (`isOwnedMedia`); Cast ids that are not the user's members of the right kind are dropped (a look only with its character).
- **Why continuity by reference, not the last frame:** the movie creator (13.43) cuts the last frame with ffmpeg, which the deployed site does not have; a frame shot with the previous frame as reference works on any host and keeps the face through the Cast references.
- **Not yet:** one-file export (joining clips needs ffmpeg on a worker, planned with the Artifix cloud engine), audio lanes (narration and music, from 13.43's ElevenLabs path), the engine choice.
- **Status:** Built. `pnpm typecheck`, `pnpm lint`, `pnpm build` pass; `tests/films.test.mjs` passes (validation, continuity, every plane resolved against the catalog, playback order); `tests/films-owned.test.mjs` (cross-user access, media kinds and Cast ids) skips in this sandbox (no MongoDB binary).

### 13.80 Style packs, the film flow and film audio (steps 3–4 of the SimpliGen plan)

- **Owner's ask (2026-10-28):** "build everything" from the 13.78 plan.
- **Style packs** (`lib/cast/styles.ts`, after SimpliGen's preset packs): eight looks of our own (Cinematic, Golden hour, Phone candid, Editorial, Neon night, Product ad, Documentary, Anime), each a shot type, lighting, atmosphere and lens. A style adds one "Style: …" sentence to the prompt (Anime drops "Photorealistic"); it changes neither the model nor the references, so it is free and works on every engine. Picked per shot on `/cast/[id]` and per film on `/films/[id]` (`films.styleId`).
- **Flow: "Make the whole film"** (after SimpliGen's flow engine, built for the one chain Artifix needs): `nextFlowStep` finds the first clip without a frame, else without a video, in film order (a frame may continue from the previous one). The page runs each step on the chosen engine, waits for it, sets the result and saves the film after every step, so a stop or a failure keeps what was made; pressing it again carries on. "Stop after this step" ends it cleanly.
- **Audio:** a narrator voice per film (the account's ElevenLabs voices, `elevenlabs-voices`), a narration line per clip (`narrationPlane`, `elevenlabs-tts`) and one instrumental music track (`musicPlane`, `elevenlabs-music`, as long as the planned clips, 3–300 s). Both run on Artifix cloud with credits whatever the engine, attach to the clip or film when done, and must be the user's own audio when saved. The preview plays each clip's narration with it and the music under the whole film at 35 % volume.
- **Status:** Built. Tests in `tests/films.test.mjs` and `tests/engines.test.mjs`.

### 13.81 Engines: Artifix cloud and Your PC (step 5)

- **Owner's ask:** Artifix's "own way" next to Higgsfield, friendly to low-income countries: both the customer's own PC and an Artifix-run GPU cloud (13.78).
- **Artifix cloud** (the panel's first choice): the catalog models on Higgsfield, with credits, as before.
- **Your PC** (free, no credits): the Cast and film pages talk from the browser to the ComfyUI on the user's own computer (the 13.58 installer's engine). `localJobFor` maps a plane to a bundled 13.41 workflow: an image without references → Z-Image; with references → Qwen Image Edit 2511 from the first reference (the look or face, or the previous frame; the other references are dropped and counted); a video → Wan 2.2 5B image to video from the start frame (24 fps, 4n+1 frames, ≤ 121 ≈ 5 s). Fast (fewer steps, ≤ 73 frames) or Best. The 1080p upscale stays off, so a stock ComfyUI with the installer's models runs it. The minor filter (13.41) checks every prompt first.
- **How it runs (`lib/engines/comfy-browser.ts`):** reference image fetched from our `/media` and sent with POST /upload/image, POST /prompt, GET /history every 3 s, GET /view; cancel sends POST /interrupt. The result is uploaded to the user's library with the normal signed upload (13.19), so it is owned media for Cast, films and the generator. The address (default `http://127.0.0.1:8188`), engine and speed are per-viewer preferences in localStorage (decision 5.4).
- **Security:** ComfyUI must allow exactly this site: the installer's launcher now adds `--enable-cors-header <SiteOrigin>` (default `https://artifix-studio.vercel.app`, an https origin only; never `*`, which would let any website drive the PC). Addresses are http(s) without credentials or queries. Nothing about the user's PC reaches our servers except the uploaded result.
- **Not built (needs the owner):** the Artifix-run GPU cloud (open models on rented GPUs, cheaper credits): it needs a GPU provider account, a server address and a price table; the same 13.41 workflows and this mapping will drive it from the server. Unverified: a real run against ComfyUI from the deployed site (Chrome's local-network access prompt, the CORS flag on ComfyUI 0.42), and Qwen Edit's single-reference identity quality versus Nano Banana's ten.
- **Status:** Built; mapping, workflow building and address rules tested in `tests/engines.test.mjs`.

### 13.82 One-file film export in the browser

- **Owner's ask (2026-10-28):** "continue with your work" after merging 13.78–13.81; the open item from 13.79 was a one-file film.
- **What:** "Export film" on `/films/[id]` (`components/films/film-export.tsx`, helpers in `lib/films/export.ts`). The finished clips play in order into a canvas (720p class by aspect: 1280×720, 720×1280, 960×960; each frame letterboxed, never stretched), each clip's narration and the music (35 %, as in the preview) mix through Web Audio, and `MediaRecorder` records canvas + mix. MP4 where the browser records it (Chrome, Edge, Safari), else WebM. The result downloads, and an MP4 can be saved to the library through the normal signed upload (the upload contract accepts `video/mp4` only, ≤ 200 MB). Cancel stops it.
- **Why in the browser:** joining clips on the server needs ffmpeg, which the deployed site does not have; recording in the browser costs nothing, needs no GPU, and works on the same low-power machines as the rest.
- **Trade-offs:** it takes as long as the film plays and the tab must stay open; quality is the recording bitrate (6 Mb/s), not a lossless join.
- **Verified:** Chromium (the container's Playwright build) recorded two 2 s test clips plus a narration line into one 4.1 s 720×1280 file with video and audio (that build has no H.264 encoder, so it wrote VP9/Opus in MP4; regular Chrome picks `avc1`). Helpers tested in `tests/film-export.test.mjs`.
- **Status:** Built.

### 13.83 The free engine on rented GPUs (RunPod, Google Colab) and an origin guard

- **Owner's ask (2026-10-28):** a free cloud option such as RunPod or Google Colab, next to Artifix cloud (Higgsfield, billed to the owner's key) and Your PC.
- **Finding:** neither is a free server Artifix can run for customers. RunPod bills per second (about $0.20–0.70/h for a suitable GPU). Free Colab does not allow generation web UIs or remote connections like this, and stops sessions; a paid Colab plan does. So both run the same free engine as Your PC, rented and paid for by whoever uses it, and the owner pays nothing.
- **What:**
  - `/engine` (marketing chrome; footer "Free engine"; linked from the engine panel): how to run the engine on your PC, on a RunPod GPU pod, or in Colab.
  - `public/engine/artifix-engine.sh`: installs ComfyUI v0.42.1, VideoHelperSuite, the origin guard and the models the Your PC workflows load (image ~51 GB, video ~18 GB, `ARTIFIX_MODELS`), from the same URLs as `installer/manifest.json`, then starts ComfyUI on `0.0.0.0` with `--enable-cors-header <site>`. Served from the site so customers can `curl` it from a RunPod terminal even though the repository is private. RunPod's `https://<pod>-8188.proxy.runpod.net` address goes into Your PC.
  - `public/engine/artifix-engine.ipynb`: a Colab notebook that writes the same script, starts it, and opens a Cloudflare quick tunnel (`https://….trycloudflare.com`) to paste into Your PC. It says a paid plan is required.
- **Origin guard (security fix to 13.81):** ComfyUI's `--enable-cors-header` only adds CORS headers and turns off its own cross-site check, so any website could queue jobs on the engine with a "simple" (`text/plain`) POST that needs no preflight. `comfyui/artifix_nodes/origin_guard.py` puts a check back: a request whose Origin is neither the allowed site nor the engine itself gets 403 (preflights too); requests without an Origin (scripts, our server) pass as before. It loads with Artifix's ComfyUI node (the installer now copies every file of the node, which also ships `lora_info.py`, missing until now) and as a one-file node on rented GPUs. Verified against an aiohttp server set up like ComfyUI 0.42.1 (CORS middleware first, the guard inserted by a custom node before start): a cross-site `text/plain` POST and its preflight get 403 and queue nothing; the site, no-Origin and same-origin requests pass.
- **Not verified:** a full RunPod or Colab run (no GPU in this environment), and Google's current Colab terms (their FAQ host is outside this session's network); the guidance follows their published free-tier restrictions as known.
- **Status:** Built. `tests/cloud-engine.test.mjs`: model list and URLs match the manifest, every file the three workflows load is installed, one https origin everywhere, the notebook carries the same script, the guard ships in all three places.

### 13.84 Talking video: every chunk starts fresh from the photo

- **Date:** 2026-10-29
- **Why:** with the template's `WanSoundImageToVideoExtend`, every chunk after the first continued from the previous chunk's motion and drifted on our runs: at 4.8 s the head jumped, the held drink vanished and the face changed.
- **Decision:** each 77-frame chunk is its own `WanSoundImageToVideo` from the photo, seeded `seed + i`. The first chunk reads the whole voice line, as the template does (a trimmed first slice rendered as colour noise in a test); later chunks read their own `TrimAudioDuration` slice (start `i × 77/16 s`). Each chunk is decoded with the template's first-frame trick and cut to exactly 77 frames, so the voice stays in sync; the chunks are joined with `ImageBatch`. The joins are jump cuts.
- **Status:** Built. A 7.1 s Maya test on the RTX 4060 (20 steps, ~32 min per chunk) kept the same face, outfit and drink across the cut.

### 13.85 From SimpliGen: style prose, engine diagnosis, GPU pre-check, low-RAM launch, clip fades, one-piece talking video

- **Date:** 2026-10-29
- **Why:** the owner asked to apply what SimpliGen does well to Artifix's site and engine. A read-only study of its source (branch `simpligen-source`) ranked the gaps; each item below is our own code after its mechanism, not a copy. Not taken: its license/activation and paid-feature delivery, its telemetry (an embedded ingest token, Sentry reports), its `sk-simpligen-` keys, NSFW LoRA levels, and its workflows, presets and preview media.
- **Decision:**
  - **Style prose** (`lib/cast/styles.ts`): a style writes a still as shot → light → mood → camera ("Style: …, lit by …. Mood: …. Captured with ….") and a video as camera → look → mood ("Camera: …. Look: …. Mood: …."). Film clips now carry the film's style into their video prompt (`clipPlane(clip, style)`); before, only frames did.
  - **Engine diagnosis** (`lib/engines/diagnose.ts`): ordered rules give each known ComfyUI failure a severity, title and fix: GPU out of memory, PC out of RAM (`DefaultCPUAllocator`, WinError 1455), driver too old, Visual C++ runtime missing (WinError 126/1114 on torch DLLs), broken PyTorch, missing file, missing node, interrupted; `failedCustomNodes` reads "(IMPORT FAILED)" lines. Used by the admin runner (`explainFailure`) and the browser "Your PC" engine.
  - **GPU pre-check** (`lib/engines/gpu-check.ts`): after Test connection, the Your PC panel says whether the PC can run the engine. It blocks with no NVIDIA card, cards older than RTX 20 / GTX 16, or under 4 GB of VRAM; warns under 8 GB of VRAM, under 32 GB of RAM, and for laptop GPUs. `checkEngine` now also returns `ramGb`.
  - **Low-RAM launch:** `--disable-pinned-memory` on GPU PCs with 16 GB of RAM or less (`recommend()` and the installer's launcher).
  - **Clip fades** in the browser film export: each clip's picture and sound fade in and out over 0.25 s (at most a quarter of a short clip), so joins dip instead of jumping.
  - **Talking video, one piece:** lines up to 10 s (161 frames) render as a single S2V piece on Wan's 4n+1 grid (117 frames for 7.1 s), so there is no join; longer lines keep the 13.84 fresh chunks.
- **Status:** Built; 2,206 tests pass. The panel verdict, the export fades and the one-piece render still need a live check (the render was running when this was written).

### 13.86 From SimpliGen, round 2: free memory after cancel and out-of-memory, job-sized advice, prompt tuning per model

- **Date:** 2026-10-29
- **Why:** the owner asked to keep bringing SimpliGen's engine strengths into Artifix. A second read-only study of its source ranked the remaining gaps; these are the small, high-value ones. Our own code after its mechanisms, nothing copied.
- **Decision:**
  - **Free memory** (`lib/local-gpu/runner.ts`): a cancel now follows ComfyUI's interrupt with `POST /free` (unload models, free memory), since an interrupt leaves the half-run job's weights in RAM and VRAM. A step that fails out of memory (GPU or PC) frees the same way before its automatic retry.
  - **Job-sized advice** (`memoryAdvice` in `lib/engines/diagnose.ts`): an out-of-memory failure now names the size the job asked for and a concrete smaller one (about 480×832 worth of pixels, snapped to 16 px; two thirds of the frames on Wan's 4n+1 grid), or says the job is already small.
  - **Prompt tuning** (`lib/engines/prompt-tune.ts`): Your PC jobs drop Stable Diffusion habits the local models don't read ("(word:1.3)" weights, "((word))", quality-tag lists such as "masterpiece, 8k"); Wan videos without any camera words get "The camera holds steady with natural, smooth motion." A prompt made only of tags is left as it is.
- **Next from the study:** a self-running local queue with pause and reorder, per-preset step/CFG controls, SeedVR2 video upscaling, a model download manager with checksums and resume, SageAttention, and LTX-Video as the big new family.
- **Status:** Built; typecheck, lint and tests pass (2,208). `/free` checked against the running engine (200).

### 13.87 Local queue: pause, resume and reorder (from SimpliGen's queue runner)

- **Date:** 2026-10-29
- **Why:** the owner chose the queue next from the 13.86 study. SimpliGen's queue pauses between jobs and can be reordered; ours ran oldest first and only waited for LoRA training.
- **Decision:**
  - **Pause / Resume queue** on `/admin/local-gpu` ("Queue and history"): the running job finishes, nothing new starts until Resume. The pause is kept in `<dataDir>/queue.json`, so it survives restarts (`queue-pause` / `queue-resume` actions; `queuePaused` in the GET).
  - **Run sooner / Run later** on waiting jobs (queued, nothing sent to ComfyUI yet): swaps its place with the next waiting job (`runner.move`, `move-up` / `move-down`). Jobs carry an optional `queueOrder` key (createdAt until moved); the runner takes jobs in `runOrder`. Started jobs keep their place.
  - **Controls:** per-job steps and CFG already exist in the studio's settings (13.58 onward), so no new control was needed.
- **Status:** Built; typecheck, lint and tests pass (2,209, including a queue test against the mock ComfyUI). The buttons have not been clicked in a signed-in admin session yet.

### 13.88 HD video (SeedVR2) and core frame smoothing (2026-10-29)

- **Context:** A local fast-vs-quality comparison of every workflow (2026-10-29) showed the local videos were 480p or soft next to SimpliGen-class output. SimpliGen's edge is its finishing passes, not different models.
- **Decision:**
  - **HD video:** `applyHd` adds a SeedVR2 3B pass that resizes every frame to a 1920 px long side, restores it in one step in VRAM-sized temporal chunks, and color matches it. It uses ComfyUI's own SeedVR2 nodes, wired like ComfyUI's "Upscale Video (SeedVR2 3B Int8)" blueprint. It replaces the Real-ESRGAN 1080p pass when on. Files: Comfy-Org/SeedVR2 `seedvr2_3b_int8_convrot.safetensors` (3.5 GB) and `seedvr2_ema_vae_fp16.safetensors` (0.5 GB). The 7B (8.3 GB) does not fit 8 GB cards.
  - **Core smoothing:** when the RIFE pack is missing, `smoothInputs` falls back to ComfyUI's built-in `FrameInterpolate` with Comfy-Org's `film_net_fp16.safetensors` (69 MB).
  - **"Your PC" engine:** best-quality videos get both passes when the user's ComfyUI has them (`hdReady`, read from /object_info); otherwise the plain job runs.
- **Status:** Built; typecheck, lint and 2,210 tests pass. Hand test on the RTX 4060: a 480×832, 81-frame Wan 2.2 14B Lightning clip became 1108×1920 at 32 fps (161 frames) in 24 min, visibly sharper. Known open: the Wan 2.2 5B text-to-video at 121 frames / 50 steps came out garbled in the comparison (cause not yet found); the app's local engine does not use that setting.

### 13.89 Best-quality local images: fast render + SeedVR2 (2026-10-29)

- **Context:** The owner compared Z-Image quick (12 steps) with best (25 steps + latent refine): best was sharper but its background was blurrier and some shapes were distorted; the latent refine resamples and warps.
- **Decision:** On the "Your PC" engine, a best-quality image now renders with the fast steps, then runs the 13.88 SeedVR2 pass at twice the size (`applyHd` on SaveImage; 896×1152 → 1792×2304) in place of the refine. It keeps the quick framing, does not warp, and adds about 15 s on an RTX 4060 (vs ~7 min more for the old best). Without the SeedVR2 files the old best (25 steps + refine) runs.
- **Blend (same day):** a 10-subject test showed SeedVR2 melting soft, dark rock into swirls on stills, so images now mix 60% SeedVR2 with 40% plain Lanczos (`ImageBlend`); 1.5× was worse. Videos keep the pure pass.
- **Status:** Built; lint and tests pass. Rendered two prompts, then 10 subjects × quick/slow in two rounds, through `localWorkflow` on the RTX 4060 and compared crops: clearly sharper skin, hair, fabric. SeedVR2 can add tiny details (a nose stud appeared once).

### 13.90 Slow local images: full-step render + full-strength SeedVR2 (2026-10-30)

- **Context:** The owner asked that the upscaler enhance detail, never remove it. The 13.89 60/40 blend cut SeedVR2's added fine detail by about 40% (Laplacian measure on three hard cases). The real cause of the swirls was the 12-step base: too soft in the shadows, so SeedVR2 invented texture there.
- **Decision:** A best-quality image now renders with the workflow's full steps (Z-Image 25, no latent refine), then SeedVR2 at twice the size at full strength with wavelet color matching. Supersedes the 13.89 fast base and blend. Takes about 2½–4 min on an RTX 4060; the slow framing differs from quick (different step count).
- **Status:** Measured 3–5× the fine detail of a plain Lanczos resize, no smearing on cliff, portrait and dog close-ups; five new subjects rendered quick/slow through `localWorkflow`. Text in images (watch dials) stays garbled: that is Z-Image, not the upscaler.

### 13.91 Best-quality local images: prompt enhancer, best of 4, face repair, detail pass, Qwen-Image for text (2026-10-30)

- **Context:** The owner asked for images "100% better" than 13.90, with every improvement on the table.
- **Decision:** A best-quality Z-Image job now (1) enhances the prompt by subject (`enhancePhotoPrompt`, user's words first), (2) renders 4 candidates and keeps the sharpest by Laplacian spread minus clipping (`lib/engines/pick-best.ts`, scored in the browser), (3) redraws each face with our own YuNet nodes (`ArtifixFaceCrops`/`ArtifixFacePaste`, denoise 0.35), (4) runs a 1.5× tiled detail pass at denoise 0.3, then (5) SeedVR2 at 2×. Prompts asking for written text (signs, labels, "that says…") route to Qwen-Image 2512 with the 8-step Lightning LoRA. Fast mode is unchanged. Hands are not repaired: that needs ComfyUI-Impact-Pack, which the owner installs themselves.
- **Status:** Five subjects rendered through the runner's flow: faces, fur and wood detail clearly improved; the bakery sign is legible (one extra letter: "Pãno"). Best-quality Z-Image takes about 45 min on an RTX 4060 (four candidates plus finishing); the quick path stays about 1½ min.

### 13.92 Faster best images (previews, int8 Z-Image), hand repair, Wan 14B Lightning for best video (2026-10-30)

- **Context:** The owner wanted SimpliGen-class speed with 13.91's quality, hand repair, and SimpliGen's image-to-video model. Timing on an RTX 4060 (8 GB): a full-step batch of four candidates took 25 min of a ~45 min slow image; the 12.3 GB bf16 Z-Image does not fit 8 GB and swaps.
- **Decision:**
  - Best images render four quick previews (one seed each), score them, and render only the winning seed at full steps with face repair, hand repair, the detail pass and SeedVR2.
  - Z-Image renders with Comfy-Org's `z_image_int8_convrot` (6.2 GB): same picture, 2–3× faster. The installers and cloud engine add it; bf16 stays for LoRA training.
  - Hand repair: the Impact Pack's `FaceDetailer` with the `bbox/hand_yolov8s.pt` detector at denoise 0.4, after face repair. On only when the owner-installed Impact Pack, Subpack and detector are present.
  - Best video animates with Wan 2.2 14B + Lightning LoRAs (SimpliGen's default), 720p, 16 fps, up to 81 frames; fast video stays Wan 2.2 5B.
- **Status:** Raincoat prompt: quick 35 s (was 91 s), slow 6½ min (was 18, ~45 before the previews). Hand repair verified on three hand-heavy prompts (adds skin detail, no harm). Best video ran (1080×1920, 32 fps, 1 h 51 min) but SeedVR2 over-sharpens video: open.

### 13.93 Video Studio timeline (Phase A of the editor plan)

- **Owner's ask (2026-10-30):** a CapCut-style editor in the Video Studio, built for Artifix, plus suggestions to make it better. The plan and the suggestions are in `docs/specs/video-editor.md`. CapCut was studied from its installed file list only (which public components it bundles); its code was not decompiled or copied.
- **What:**
  - `lib/films/timeline.ts` (pure): clip edits (trim start/end, a transition into the next clip: **dip to black**, crossfade or cut), a text track (captions and titles in film time: top/middle/bottom, caption/title/label), the audio mix (music volume, ducking under narration), the layout (crossfades overlap the next clip by 0.5 s; dips take ≤ 0.25 s or a quarter of the clip on each side of the edge), `framesAt`, `textsAt`, `musicGainAt`, `splitClip`.
  - The dip to black is 13.85's soft clip edges made a per-clip choice and the default, so films made before look the same.
  - `components/films/compositor.ts`: one renderer for the preview and the export. Each clip has a video element kept in step with film time; the canvas draws the clips at time t (a fading clip over the next one) and then the captions (outlined, wrapped, scaled to the frame); clip sound, narration and music go through Web Audio, the music ducked under narration. The export records this compositor (canvas + mix, speakers off), so it exports exactly what the preview plays. The old one-video player is removed.
  - `components/films/timeline-editor.tsx` on `/films/[id]`: canvas preview, play/pause, a ruler with a playhead (click to seek), the video track and the caption track, Split at playhead, Add caption, a panel for the selected clip (start/end, transition) or caption (text, from/to, position, look), music volume and ducking.
  - Undo/redo on the film page (buttons, Ctrl+Z / Ctrl+Shift+Z outside text fields), 50 steps.
  - Stored on the film (`clips[].trimStart/trimEnd/transition`, `texts`, `audio`), all optional in the schema, so older films load with the defaults.
- **Verified:** `tests/timeline.test.mjs` (edits, captions, cut/crossfade/dip layouts, frames and opacity, ducking, split, the film round trip through validation and the schema). The compositor ran in Chromium against generated clips: a 3 s clip trimmed by 0.5 s with a dip into a 3 s clip gave a 5.5 s film, red then near-black at the edge then blue, the title caption drawn mid-frame, and the recording carried video and audio.
- **Known:** WebM recordings carry no duration (a MediaRecorder limit), so some players cannot seek them; MP4 recording (Chrome, Edge, Safari) is unaffected. Full-quality FFmpeg export on the engine is Phase E.
- **Status:** Built.

### 13.94 One-click edits: captions from narration, cut to the beat (Phase D, first part)

- **Owner's ask (2026-10-30):** keep building the editor plan (`docs/specs/video-editor.md`) on its own.
- **What (`lib/films/smart-edit.ts`, buttons under the timeline on `/films/[id]`):**
  - **Captions from narration:** each narrated clip's line is split into caption phrases (at sentence and clause breaks, ≤ 42 characters) and timed across the narration audio's real length in proportion to their characters, from the clip's start. They replace only the plain captions they overlap; titles, labels and captions elsewhere stay. The text is the script the voice read, so it is exact, free and instant (no speech recognition needed).
  - **Cut to the beat:** the music is decoded in the browser (Web Audio) and analysed by `detectBeats` (energy-rise onsets, a local adaptive threshold of mean + 1.5 σ over ~1.5 s, ≥ 0.25 s apart); `tempoOf` averages the steady gaps. `fitToBeats` trims each clip but the last so its end lands on the nearest beat within 1 s, never shorter than 0.5 s or past its video, clip by clip. Beats show as marks on the ruler. One undo restores the cuts.
  - The compositor now exposes the real video and narration lengths it loads, which both tools use.
- **Verified:** `tests/smart-edit.test.mjs` (phrasing, caption timing and merging, beats and 120 BPM on a synthetic click track, beat fitting with reach and limits). In Chromium, an 8 s MP3 click track at 120 BPM decoded to beats every 0.5 s and 120 BPM.
- **Next in Phase D:** speech-to-text captions for clips with spoken sound, upscaling and smooth slow motion on the engine, background removal.
- **Status:** Built.

### 13.95 Stills with motion (Ken Burns): a clip without a video

- **Why:** a video run is the most expensive step of a film. For low-budget users (and the free engine on modest PCs), a clip can now use its frame with a slow zoom or pan instead, free and instant, like the photo motion every editor offers.
- **What:** `clips[].still` (`zoom-in | zoom-out | pan-left | pan-right`, or null). A clip with a frame, no video and a still motion plays (`isPlayable`, `isStill`) for its planned length; trims, transitions, captions, narration and export apply as to any clip. `stillTransform` zooms 15 % about the centre, or holds 15 % zoom and pans across the margin, so the frame never shows past its edge. The compositor draws the frame clipped to its letterboxed area. On the film page, a clip without a video offers "No video? Move the frame instead (free)". "Make the whole film" skips the video step for such clips.
- **Verified:** `tests/timeline.test.mjs` (playable rules, layout, the transform's range and symmetry, the flow skipping the video step). In Chromium, a 4 s pan-left still moved the centre pixel steadily from the red half towards the blue half of a test frame.
- **Status:** Built.

### 13.96 Film templates (Phase F of the editor plan)

- **Why:** templates are what makes CapCut easy (a finished structure you drop your own media into). Ours fill an empty film from the Cast.
- **What (`lib/films/templates.ts`, `components/films/template-picker.tsx`):** five structures of our own: Product ad (15 s, 9:16), Day in the life, Travel reel, Story teaser (16:9, narrated), Before and after. Each sets the aspect, a style pack, a music brief, its clips (scene, motion, length, transition, sometimes a still motion or a narration line) and captions/titles. Scenes and captions name {character}, {product} and {place}; the picker fills them with the user's Cast picks (and puts those members in each clip's Cast slots), or neutral stand-ins. Shown on `/films/[id]` while the film has no clips; one click fills it (undo empties it again), then "Make the whole film" makes it.
- **Verified:** `tests/film-templates.test.mjs`: every template, with and without picks, validates as a film with every slot filled; captions end inside the film; picks land in the right Cast slots; every template's first clip builds a frame request the catalog accepts.
- **Status:** Built.

### 13.97 Timeline editing on the tracks and a colour grade (Phases B and C)

- **Owner's ask (2026-10-30):** keep building Phase B "and everything else".
- **Phase B (direct editing):**
  - Clip blocks show the clip's frame as a thumbnail.
  - **Drag to trim:** each clip block has a handle on each edge (also a keyboard slider: ←/→ moves 0.1 s). The block follows the pointer; one edit is made on release (one undo step). `dragTrim` keeps the clip inside its video and at least 0.5 s long; dragging the end back to the video's end clears the trim.
  - **Music lane:** the music's waveform (`waveformPeaks`, 400 normalised peaks, decoded once per track in the browser, repeated where the music loops) with the narration lines marked over it.
- **Phase C (colour):** a film-wide grade (`films.grade`: brightness, contrast, saturation 0.5–1.5/0–2, warmth −1…1) with six looks (Natural, Vivid, Warm, Cool, Faded film, Mono). The compositor draws the clips through a canvas filter and lays warmth as a soft-light orange or blue wash (≤ 25 %); captions are drawn after, ungraded. Preview and export both use it.
- **Verified:** `tests/timeline.test.mjs` (grade clamping, filter string, wash, every look round-trips; drag-trim bounds), `tests/smart-edit.test.mjs` (waveform peaks). In Chromium, a red test frame read [216,0,39] ungraded, [51,51,51] in Mono, [221,0,33] warm and [210,0,54] cool.
- **Status:** Built.

### 13.98 Made-for-platform films (TikTok, Reels, Shorts)

- **Why:** suggestion 5 of `docs/specs/video-editor.md`: creators post vertical films to apps whose buttons and text cover parts of the frame.
- **What:** a 9:16 film can be "Made for" TikTok, Instagram Reels or YouTube Shorts (`films.platform`; null for other aspects). Captions then stay inside that app's safe area: the bottom and right margins are the clipper's (13.42: TikTok 24 %/14 %, Reels 22 %/12 %, Shorts 20 %/10 %) plus a top margin for the app header (10 %, 10 %, 8 %); captions wrap between 5 % from the left and the right margin and centre in that span. "Show the app's no-go areas" shades them over the preview (not drawn into the export). The export's file name carries the platform. The preview box now keeps the film's shape (9:16 and 1:1 were stretched to the panel's width).
- **Verified:** `tests/timeline.test.mjs` (zones, labels, 9:16-only validation).
- **Status:** Built.

### 13.99 Best video: 480p Wan 14B, Real-ESRGAN instead of SeedVR2, NAG (2026-10-30)
  - SimpliGen's raincoat sample (its embedded workflow: Wan 2.2 14B T2V + Lightning, 4 steps at CFG 1, 832×480, 16 fps, no upscale, 35 min) ignored the negative prompt (CFG 1 drops it) and much of the prompt (smiling, no dutch angle, little rain).
  - Best video now renders Wan 14B at 480p (832×480 / 480×832 / 624×624) and upscales every frame to 1080p with Real-ESRGAN (`ArtifixUpscaleFrames`), as SimpliGen's enhance does; SeedVR2 painted halos on video and stays only as the fallback without our node.
  - Each Lightning expert runs through ComfyUI's core `NAGuidance` (scale 11, alpha 0.25, tau 2.5) so the negative prompt counts at CFG 1.
- **Status:** Same request on our engine: best still 5 min + video 23 min (1920×1108, 32 fps) vs SimpliGen's 35 min at 480p/16 fps; dutch angle, sad expression and passing cars followed. 720p 14B took 3½ h on the RTX 4060 / 16 GB RAM. Open: 5–10 min long videos in 1–3 h need a faster clip model; timing next.

### 13.100 Script to film

- **Why:** suggestion 4 of `docs/specs/video-editor.md`: a creator's script should become a film without retyping it clip by clip.
- **What:** on an empty film, beside the templates, "Or from a script". `scriptScenes` splits a script at blank lines (one paragraph becomes groups of two sentences); `filmFromScript` makes one clip per scene (up to the film's 40): its narration is the scene's text, its picture description is the same text with the chosen character named, its length is the reading time at 2.5 words/s (3–15 s), the picked character, place and product fill its Cast slots, and each clip continues from the one before. The user then voices the lines and presses "Captions from narration" (13.94) and "Make the whole film" (13.80).
- **Verified:** `tests/film-templates.test.mjs` (scene splitting, reading lengths and bounds, the clip cap, picks, a valid film).
- **Status:** Built.

### 13.101 Finish film clips on your PC: upscale and slow motion

- **Why:** the "engines" step of `docs/specs/video-editor.md`: a made clip should be improved on the user's own GPU for free, as CapCut does on its servers.
- **What:** with Your PC chosen, every clip with a video shows "Upscale to 1080p" and "Slow motion (2×)". The browser uploads the clip to the user's ComfyUI and runs `clipFinishWorkflow` (`lib/engines/clip-finish.ts`): core `LoadVideo` and `GetVideoComponents` decode it; upscale runs our `ArtifixUpscaleFrames` with Real-ESRGAN to a 1920 px long side, keeping the sound and frame rate; slow motion runs RIFE VFI (or core FILM) and plays the doubled frames at the clip's own rate, so it runs twice as long, without sound. The result goes to the library and replaces the clip's video (undo restores it). The pass is checked against `/object_info` first and fails in words when missing. The rented-GPU script gains the Frame-Interpolation pack and Real-ESRGAN; it does not ship the Artifix nodes, so upscale there waits on them. Speech-to-text stays out: it needs faster-whisper, which ComfyUI does not have.
- **Verified:** `tests/clip-finish.test.mjs` (every link names a node; upscale and slow-motion wiring; the FILM fallback; the missing-pack error). Not yet run against a real ComfyUI.
- **Status:** Built.

### 13.102 Fill a gap, and slide, zoom and whip transitions

- **Why:** `docs/specs/video-editor.md` Phase D ("Fill a gap", where Artifix beats CapCut: the same face, place and products in the new shot) and Phase C (more transitions).
- **What:** between any two clips, "Add the shot between clips N and N+1" inserts `bridgeClip`: a 3 s clip whose description names the moment just before and just after, with the Cast of the clip before (or after), both clips' products and "continue from the previous clip" on. "Make the whole film" then makes its frame and video like any other. Into the next clip a clip can now also slide, zoom or whip pan (`OVERLAP_SECONDS`: 0.5, 0.5, 0.3 s, at most half of the shorter clip). `framesAt` answers each picture's motion (offset, zoom, blur) besides its opacity; the compositor moves the canvas for it, so the preview and the export match. Stored films keep their transitions; the schema takes the new names from `TRANSITIONS`.
- **Verified:** `tests/films.test.mjs` (bridge Cast, wording, insertion, clip limit), `tests/timeline.test.mjs` (overlaps, half-way slide positions, whip blur, zoom scale and fade).
- **Status:** Built.

### 13.103 Word-by-word captions

- **Why:** `docs/specs/video-editor.md` Phase C (word-by-word captions, the clipper's karaoke style of 13.42) on films.
- **What:** a fourth caption look, "Word by word" (`words`): bold, a little larger, with the word being spoken in yellow and slightly enlarged. `spokenWord` times each word by its length plus one (a voice's pace) across the caption's span. "Word-by-word captions" beside "Captions from narration" makes them from the voiced narration; either kind replaces the other in the same stretch. The compositor draws it, so the preview and the export match.
- **Verified:** `tests/timeline.test.mjs` (word timing and bounds, the style is stored), `tests/smart-edit.test.mjs` (made from narration, replaces plain captions). Rendered in Chromium through the compositor at 720×1280 (and the slide of 13.102 at its midpoint).
- **Status:** Built.

### 13.104 Filmstrips on the clip track

- **Why:** `docs/specs/video-editor.md` Phase B (thumbnail strips on the tracks); the track showed only each clip's first frame. The music track already had its waveform (13.94).
- **What:** each clip on the timeline shows frames from its video. `components/films/filmstrip.tsx` samples eight frames per video URL (`stripTimes`: the middle of each eighth), one video at a time, as 72 px JPEGs kept for the tab; `stripInRange` shows the ones inside the clip's trimmed part (the nearest one when the part is very short), so trimming never samples again. Stills keep their frame. Not cached across visits yet (IndexedDB is a later step).
- **Verified:** `tests/timeline.test.mjs` (sample times, trimmed ranges, the nearest-frame fallback); sampling run in Chromium on a 3 s MP4 (8 frames).
- **Status:** Built.

### 13.105 WebM exports carry their duration

- **Why:** a known limit of the browser export (13.82): MediaRecorder's WebM has no Duration, so players show no length and cannot seek. Browsers that record MP4 (Chrome, Edge, Safari) already get one; WebM is the fallback (Firefox).
- **What:** `setWebmDuration` (`lib/films/webm-duration.ts`, pure) walks the EBML to the Segment's Info, reads TimecodeScale, and overwrites a Duration or inserts an 8-byte one, growing Info's size in place. Segments of known size are left unchanged (MediaRecorder writes "unknown"). The export runs it on WebM recordings with the film's length.
- **Verified:** `tests/webm-duration.test.mjs` (insert, overwrite, odd files untouched); a real Chromium MediaRecorder WebM went from `duration=N/A` to `4.000000` in ffprobe and still decodes fully with ffmpeg.
- **Status:** Built.

### 13.106 Full-quality film render on the engine (FFmpeg node)

- **Why:** `docs/specs/video-editor.md` Phase E: the browser export records in real time at the browser's quality; a creator needs exact frames, proper encoding, loudness right for platforms and a seekable MP4, on the free engine.
- **What:** `ArtifixRenderFilm` (`comfyui/artifix_nodes/film_render.py`) takes the film as a structured description, never FFmpeg arguments. `parse_spec` checks every number's range, the transition and motion names, and that every file is a plain name inside ComfyUI's `input/artifix` folder. `build_command` makes one FFmpeg graph:
  - clips scaled into the frame and trimmed exactly, dips as fades;
  - slide, zoom, whip and crossfade as xfade at the timeline's film times;
  - stills with the preview's Ken Burns as zoompan;
  - the grade as colour filters;
  - caption PNGs overlaid in their time spans;
  - clip sound, voice lines and music mixed in film time, the music ducked under the voices (sidechain), loudness normalised to -14 LUFS;
  - H.264 through NVENC when the GPU has it, else libx264 CRF 18, AAC 192k, `+faststart`.

  Progress comes from FFmpeg's `-progress`; FFmpeg is found on PATH or through imageio-ffmpeg (already installed by the Artifix installer). `lib/films/render-spec.ts` builds the description from the same timeline layout as the preview; `captionFrames` lists the caption images (one per word for word-by-word captions) for the browser to draw with the compositor's `drawText`. The editor button that uploads, renders and brings the file back is the next step.
- **Verified:**
  - `tests/python/test_film_render.py` (input checks, path escapes, graph contents, a real render of the right length with sound);
  - `tests/film-render.test.mjs` (the TypeScript description, caption frames, and the TypeScript description rendered by the Python node with FFmpeg);
  - frames from that render checked by eye (mid-whip, a contained still).
- **Status:** Built (engine side).

### 13.107 "Full quality on your PC" in the film export

- **Why:** the editor side of 13.106.
- **What:** with Your PC chosen, the export panel shows "Full quality on your PC" beside "Export film". The browser reads the clips' real lengths, draws every caption frame (`captionFrames`) with the compositor's `drawText` into transparent PNGs, and `runFilmRender` (`lib/engines/comfy-browser.ts`) sends the media and captions to ComfyUI's `input/artifix`, runs `ArtifixRenderFilm` with the `renderSpec` description, follows its progress and brings the MP4 back; it then downloads or saves to the library like the browser export. An engine without the node is told to update.
- **Verified:** `tests/film-render.test.mjs` runs `runFilmRender` against a stand-in ComfyUI server that stores the uploads and runs the real Python node with FFmpeg; the MP4 comes back, the description has the right film length and engine file names. Not yet run on a real ComfyUI.
- **Status:** Built.

### 13.108 Rented engines get the Artifix nodes

- **Why:** RunPod and Colab engines only had the origin guard, so clip upscale (13.101) and the full-quality film render (13.106, 13.107) worked on Windows installs only.
- **What:** `pnpm engine:nodes` (`scripts/sync-engine-nodes.mjs`) copies every `comfyui/artifix_nodes/*.py` to `public/engine/nodes/`. `artifix-engine.sh` (and its Colab notebook copy) downloads them into `custom_nodes/artifix_nodes`, removes the older guard-only `artifix_guard` folder (the pack installs the same guard), and adds imageio-ffmpeg (the render's FFmpeg) and headless OpenCV (face repair). `public/engine/artifix-guard.py` stays for notebooks saved before this.
- **Verified:** `tests/cloud-engine.test.mjs` (the script's NODES list is every node file; the public copies match the source byte for byte; the Colab notebook carries the same script).
- **Status:** Built.

### 13.109 Your own films as templates

- **Why:** `docs/specs/video-editor.md` Phase F ("a template is a film with empty slots"): a creator who made one good film wants the next one in the same shape. Sharing templates in the community feed needs moderation and stays a later step.
- **What:** while a film is empty, the template picker also offers "Copy one of your films" (up to 20 of the user's films that have clips, read with the page's owned-film list). `filmAsTemplate` copies the clips (scene, motion, length, Cast slots, transition, still motion, narration line), captions, style, voice, music brief, grade, mix and platform with new ids, and clears every made file (frames, videos, voices, music) and the trims, so the new film is made fresh. Saving goes through the usual `updateFilm` checks.
- **Verified:** `tests/film-templates.test.mjs` (structure kept, files and trims cleared, new ids, a valid film, the source untouched).
- **Status:** Built.

### 13.110 Filmstrips kept in the browser

- **Why:** 13.104 sampled every clip's frames again on each visit; the plan (Phase B) keeps them per viewer.
- **What:** `components/films/strip-cache.ts` keeps each sampled strip in this browser's IndexedDB by video URL (a per-viewer convenience, like the last-used model: nothing is shared or sent). The filmstrip reads it first and samples only on a miss; past 300 strips the oldest go. Every call fails soft, so a private window or blocked storage just samples as before.
- **Verified:** in Chromium (cap lowered to 3): a miss reads null, a saved strip reads back, the two oldest of five are dropped.
- **Status:** Built.

### 13.111 Remove background with BiRefNet on the engine

- **Why:** `docs/specs/video-editor.md` Phase D ("Remove background: an open matting model"); the owner chose BiRefNet. RMBG-2.0 is BiRefNet retrained on private data under a non-commercial licence, so the original MIT weights are used.
- **What:**
  - **Model:** `ArtifixRemoveBackground` (`comfyui/artifix_nodes/remove_background.py`) runs BiRefNet's official ONNX export (GitHub release v1, general model, Swin-tiny backbone, 224 MB) with onnxruntime. It uses the GPU when onnxruntime-gpu finds CUDA through PyTorch's libraries, else the CPU. The bigger general model (972 MB) is used instead if the owner adds it to `models/birefnet`.
  - **Image handling:** the picture is read at 1024×1024 with ImageNet normalisation. The model's logits become an alpha channel at the picture's own size, and the result is a transparent PNG. The input must be a plain name inside `input/artifix`.
  - **Install:** the installer gains the model (manifest `birefnet`, AI OFM group) and `onnxruntime-gpu`. The rented-GPU script gains both, and the node ships with the pack (13.108).
  - **In the editor:** with Your PC chosen, a Cast member's reference images get "Remove background". The cut-out goes to the library and is added as a new picture; the original stays.
- **Verified:**
  - `tests/python/test_remove_background.py` covers input normalisation, logits to alpha, model preference, and the real model when `ARTIFIX_BIREFNET` is set.
  - `tests/remove-background.test.mjs` runs `runCutout` against a stand-in ComfyUI running the node.
  - Both were run here with the real lite model: subject kept, background gone. A cafe portrait was checked by eye (hair, cup and phone cut cleanly; 34 s on this CPU including loading).
- **Status:** Built. Video background removal (per frame) is a later step.

### 13.112 Replace a clip's background (BiRefNet on video)

- **Why:** the owner asked for video background removal after 13.111.
- **What:** `ArtifixRemoveVideoBackground` (same module as 13.111):
  - FFmpeg decodes the clip to raw frames, BiRefNet masks each frame, and the subject is placed on a new background. The choices are green screen (0,177,64, for keying elsewhere), black, white, the clip itself blurred, or a picture cover-fitted to the frame.
  - FFmpeg encodes H.264 with the clip's own sound.
  - The result is an MP4, not transparent video: the library takes MP4 only, and a background is what a film clip needs.
  - On the GPU every frame is masked. On the CPU the model runs on every third frame and the last, and the masks between are blended linearly, about three times faster, for low-power engines.

  In the film editor, with Your PC chosen, a clip with a video gets "Replace background" beside Upscale and Slow motion. "The clip's place" (its Cast location's first picture) is offered first, so a character can be moved into the film's location. The new clip replaces the old (undo restores it) and lands in the library.
- **Verified:**
  - `tests/python/test_remove_background.py` covers mask blending, every background, a real FFmpeg round trip (size, frame count, sound, green corner, white subject) and the real model on a short clip when `ARTIFIX_BIREFNET` is set.
  - `tests/remove-background.test.mjs` runs `runVideoCutout` against a stand-in ComfyUI: clip and place picture sent, the new clip back with the picture behind.
  - Checked by eye with the real model: the cafe portrait as a moving clip, placed on the beach picture.
- **Status:** Built.

### 13.113 Video upscale: 30% Real-ESRGAN over a plain resize (2026-10-30)
- **Why:** the owner saw cracked, veiny skin and eyes with a double rim in the best-quality raincoat video. Tested step by step on the same shot and seed: Wan 14B's raw 480p frames, NAG and the RIFE smoothing were clean; `RealESRGAN_x4plus` at full strength turned raindrops on skin into cracks and gave the eyes a glassy rim.
- **What:** `applyUpscale1080` blends the Real-ESRGAN frames with the plain frames through ComfyUI's core `ImageBlend` (`blend_factor` 0.7, so 30% Real-ESRGAN; `UPSCALE_STRENGTH`). `ImageBlend` joins `UPSCALE_1080_NODES` and the mock ComfyUI.
- **Verified:** the full best-video pipeline on the same look-up shot (Wan 14B Lightning 480p, NAG, upscale, RIFE): no cracks, natural eyes, slightly softer; 22 min for 5 s at 1920×1108, 32 fps. Speed per 5 s clip at 480p before finishing: Wan 14B Lightning 4–7 min, Wan 5B 5½ min (mushy faces), Wan 2.1 1.3B 11 min.
- **Status:** Built. Open: 5–10 min videos in 1–3 h do not fit all-video on an 8 GB card (14B: ~4–8 h for 5 min); a mix with stills with motion is next to size.

### 13.114 Best video: two real-CFG motion steps before Lightning (2026-10-30)
- **Why:** after 13.99 and the blended upscale, best video still followed the prompt loosely: her thumbs barely moved, she only glanced up, no falling rain. The Lightning LoRAs damp motion and run at CFG 1.
- **What:** `applyMotionSteps` puts a third `KSamplerAdvanced` in front of the Lightning pair: the high-noise expert as loaded (a character LoRA included, no Lightning) at CFG 3.5 for steps 0–2 of a 6-step schedule, then high Lightning 2–4 and low Lightning 4–6 (`MOTION_CFG`). On for best video (Wan 14B Lightning); core nodes only.
- **Tested** on the raincoat look-up shot, same seed, raw 480p: current 7 min, motion steps 10 min (looks fully up, rain streaks show, slight camera drift), 576p 13 min (sharper, same small motion; not adopted: twice the time). Full pipeline through `localWorkflow` (motion steps, NAG, 30% Real-ESRGAN, RIFE): 30 min for 5 s at 1920×1108, 32 fps; she texts, looks up, sighs, looks down; falling rain, a passer-by with an umbrella, clean face.
- **Status:** Built. Open: the camera drifts a little despite "camera static".

### 13.115 Best video finishes in 7 min, not 33: smoothing before the upscale, Real-ESRGAN in half precision (2026-10-31)
- **Why:** a 5 s best video took 30 min, and the finishing passes, not Wan, took most of it. Timed node by node on the raincoat clip's raw 480p frames (81 frames, RTX 4060 8 GB, 16 GB RAM): Real-ESRGAN upscale 287 s, frame smoothing (core FILM) at 1920×1108 1,669 s. The same smoothing at 832×480 takes 14 s.
- **What:** `buildWorkflow` applies smoothing before the upscale (Real-ESRGAN or the SeedVR2 fallback), so new frames are made at the render size and every frame is then upscaled. `ArtifixUpscaleFrames` runs the model under fp16 autocast on CUDA when the model supports half precision, and in one tile per frame while it fits (halved on out of memory, as before).
- **Measured:** finishing the same clip: 1,986 s (upscale, then smoothing) → 529 s (smoothing first) → 409 s (and half precision). Against the old order the result is 45 dB PSNR; fp16 against fp32 is 47 dB PSNR, SSIM 0.992; a face crop of an in-between frame shows no difference.
- **Status:** Built. Users get the faster node once the installer copies the new `artifix_nodes`; an older node still works, at the old upscale speed.
### 13.116 What your engine can do

- **Why:** the engine features (13.101, 13.106, 13.111, 13.112) each need nodes, models or tools on the user's engine; a missing one only showed up as an error after pressing a button.
- **What:**
  - **Route:** `GET /artifix/capabilities` (`comfyui/artifix_nodes/capabilities.py`, read-only, behind the origin guard) answers whether FFmpeg, onnxruntime (and its CUDA provider) and the BiRefNet model are present.
  - **Feature list:** `engineFeatures` (`lib/engines/features.ts`) combines it with ComfyUI's `/object_info` into five features: upscale, slow motion, full-quality export, picture backgrounds and clip backgrounds. Each is ready or names what is missing and says to run the installer (or the engine setup) again.
  - **Panel:** "Test connection" lists them under the GPU check. The list never fails the connection test, and an engine older than this shows its Artifix extras as out of date.
  - **Sync script:** `pnpm engine:nodes` now also rewrites the rented-GPU script's NODES list and its Colab copy.
- **Verified:** `tests/engine-features.test.mjs` (a full engine, a bare ComfyUI, an engine before this route, a CPU-only one, strict parsing, and the Python route test).
- **Status:** Built.

### 13.117 Captions from speech, on the engine

- **Why:** `docs/specs/video-editor.md` Phase D ("Auto captions: faster-whisper, Your PC / RunPod engine"), CapCut's most-used one-click feature. 13.94 only captioned the narration text; clips where people talk (talking videos, the user's own footage) had none.
- **What:**
  - **Node:** `ArtifixTranscribe` (`comfyui/artifix_nodes/speech.py`) runs `transcribe.py` (the clipper's own helper, 13.42, copied into the node pack and kept identical by `pnpm engine:nodes`) on a clip in `input/artifix`, with faster-whisper large-v3 and word timestamps.
  - **Which Python runs it:**
    - on Windows installs, the installer's clipper environment (`venvs/clipper`, with the model already downloaded);
    - on rented engines, ComfyUI's own Python with faster-whisper, which the setup script now installs (the model downloads on first use);
    - `ARTIFIX_WHISPER_PYTHON` overrides both.
  - **Results:** the words come back in the job's history (`artifix_transcript`), so no file is written. `queueAndPoll` in `lib/engines/comfy-browser.ts` now serves both file jobs and data jobs.
  - **Editor:** with Your PC chosen, the timeline's one-click row gets "Captions from speech". Each video clip is transcribed in turn. `captionsFromSpeech` keeps the words inside each clip's trimmed part and moves them to film time. They are grouped like the clipper's captions (`chunkWords`: one or two short lines, a new caption at each pause) as word-by-word captions, replacing captions already in those stretches.
  - **Feature list:** the capabilities route reports `whisper`, and the engine's feature list (13.116) shows "Captions from speech".
- **Verified:**
  - `tests/speech-captions.test.mjs` covers trims, crossfade offsets, grouping and merge.
  - It also runs the Python node tests (finding the Python, helper arguments, failures in words, the helper copy identical) and `runTranscribe` against a stand-in ComfyUI.
  - `tests/engine-features.test.mjs` covers the new feature.
  - faster-whisper itself could not run here (its models are on Hugging Face, blocked in this sandbox); the helper is the clipper's, already in use.
- **Status:** Built.

### 13.118 Reframe a clip to the film's shape

- **Why:** CapCut's auto reframe. A 16:9 clip (uploaded footage, a wide generation) in a 9:16 film was shown letterboxed; creators want it cropped to fill the frame without losing the person.
- **What:**
  - **Node:** `ArtifixReframe` (`comfyui/artifix_nodes/reframe.py`) crops a clip to 16:9, 9:16 or 1:1 (`crop_size`: the largest even crop inside the clip) with the crop following the subject.
  - **Finding the subject:** BiRefNet (13.111) masks every 4th frame on the GPU (every 12th on the CPU) and the last, and each mask's centre of mass is the subject's place (`subject_centre`; an empty mask keeps the last place).
  - **Camera path:** `camera_path` fills the frames between linearly, smooths the path with a one-second moving average so the virtual camera glides, and keeps the crop inside the picture.
  - **Two passes over the clip:** find the subject, then crop every frame. The output keeps the clip's resolution, frame rate and sound.
  - **Editor:** with Your PC chosen, a clip gets "Reframe to <the film's shape>" beside Upscale and Slow motion. The engine feature list (13.116) shows it.
- **Verified:**
  - `tests/python/test_reframe.py` covers crop sizes, the centre of mass, path fill, smoothing and clamping, and a real FFmpeg render of a square crossing a wide clip. The 9:16 crop is 100×180 with sound, the square stays in frame from start to end, and a sheet of frames was checked by eye.
  - With `ARTIFIX_BIREFNET`, the real model also runs.
  - `tests/reframe.test.mjs` runs the above and `runReframe` against a stand-in ComfyUI.
- **Status:** Built.

### 13.119 Clip speed

- **Why:** CapCut's speed control, one of its most-used edits: slow a moment down, speed a walk up.
- **What:**
  - **Model:** each clip's edit gains `speed` (0.5×, 0.75×, 1×, 1.5×, 2×; 1 for films saved before), and film time is video time divided by speed everywhere.
    - `clipSeconds` gives the playing length.
    - `layoutTimeline` places each clip, its video span is `sourceEnd`, and each placed clip carries its speed.
    - `framesAt` gives the video time at film time, `splitClip` cuts the video at the right time, and `dragTrim` turns a film-time drag into a video-time trim.
    - Stills ignore speed.
  - **Preview and browser export:** the compositor plays videos at that `playbackRate`. The browser keeps the voice's pitch.
  - **Full-quality render (13.106):** reads length × speed seconds of the video, retimes the picture (`setpts`) and the sound (`atempo`). The description's `speed` is checked to 0.5–2.
  - **Editor:** the timeline's clip panel has a Speed choice for video clips.
- **Verified:**
  - `tests/timeline.test.mjs` covers parsing, the layout at 2× and 0.5×, video times halfway through, split, drag and stills.
  - `tests/film-render.test.mjs` checks speed in the render description and the film length at 2×.
  - `tests/python/test_film_render.py` checks the retime in the graph and the source span read, and a real render with a 1.25× clip has the right film length.
- **Status:** Built.

### 13.120 Stabilise a shaky clip

- **Why:** CapCut's stabilise. Phone footage and some generated clips shake; a creator wants one click to steady them.
- **What:**
  - **Node:** `ArtifixStabilize` (`comfyui/artifix_nodes/stabilize.py`) runs FFmpeg's vid.stab when this FFmpeg has it: `vidstabdetect`, then `vidstabtransform` with smoothing 20, an automatic zoom that hides the moving edges and a light sharpen. Otherwise it runs FFmpeg's built-in `deshake`.
  - **Output:** the clip keeps its size, frame rate and sound. The passes run in a temporary folder with a relative transforms file, so no Windows path is escaped inside a filter.
  - **Editor:** with Your PC chosen, a clip gets "Stabilize" beside Upscale, Slow motion and Reframe. The engine feature list shows it.
- **Verified:**
  - `tests/python/test_stabilize.py` covers both command plans and a real render of a jittered test clip: frame-to-frame shake fell from 27.4 to 5.4 with vid.stab here, and the sound was kept.
  - `tests/stabilize.test.mjs` runs that and `runStabilize` against a stand-in ComfyUI.
- **Status:** Built.

### 13.121 Clip tools panel

- **Why:** the clip's engine tools (upscale, slow motion, reframe, stabilise, new background) had grown into a row of bare buttons. A tool the engine could not run only said so after a press.
- **What:**
  - **Panel:** "Clip tools · your PC, free" lays each tool out as a card with what it does in one line. The new background has its own card with its choices.
  - **Availability:** the engine's feature list (13.116) is read once per engine address when the panel first shows (`readEngineFeatures`, `engine.features`, `engine.loadFeatures`), again from the panel's refresh button, and after Test connection. A tool the engine cannot run is greyed out with what is missing. An engine that cannot be reached leaves every tool on, so a run explains itself.
  - **Progress:** the running job shows its name beside its step, with Cancel.
  - **Cast:** "Remove background" (13.111) follows the same rule.
- **Verified:** typecheck, lint and build pass. The panel was rendered in Chromium on a throwaway preview page (removed) with a stand-in engine: one tool missing its pack, one job running, and the place background offered. Checked by eye.
- **Status:** Built.

### 13.122 Best video holds the camera unless the prompt moves it (2026-10-31)
- **Why:** after the motion steps (13.114) the camera drifted on a "camera static" shot: a streetlamp slid into view. Measured with point tracking on the background (median optical flow of the outer thirds, at 832 px wide), the raincoat clip's camera travelled 130–140 px with motion steps, 13 px with NAG alone and 4 px in SimpliGen's clip.
- **What:** `wanNegative` (prompt-tune.ts): unless the prompt names a camera move (dolly, pan, tilt, tracking, zoom, orbit, crane, push-in, pull-back, drone, "camera follows"...), best video's negative adds camera movement, pan, zoom, shake, handheld, drifting camera and tracking shot, and drops "static frame", which pushes towards any motion. The motion steps run at real CFG and NAG guides the Lightning steps, so the negative counts. `LocalJob.negative` carries it to `localWorkflow`.
- **Tested** on the raincoat shot, same seed, raw 480p, motion steps on: camera path 130 px → 30 px (camera words added) → 25 px (and no "static frame"; shipped); a lower motion CFG (2.5) instead drifted 148 px. She still texts, glances up and back down, and umbrellas pass; the look-up is smaller than with the drifting camera. Face crop clean. Render time unchanged (about 10½ min).
- **Status:** Built. Open: the look-up is a glance; a stronger "looks up" without moving the camera is next.

### 13.122 Clip sound level and mute

- **Why:** a clip's own sound (a generated clip's noise, footage with wind) often needs turning down or off under narration and music; the mix only had the music level (13.93).
- **What:**
  - **Model:** each clip's edit gains `volume`, from 0 (muted) to 2 (twice as loud) in steps of 5%. Films saved before this play at 1.
  - **Editor:** the timeline's clip panel shows a "Clip sound" slider and a Mute/Unmute button for video clips.
  - **Preview and browser export:** the compositor gives each clip's video its own gain at that level.
  - **Full-quality render:** applies `volume` to that clip's sound, and leaves a muted clip's sound out of the mix entirely.
- **Verified:**
  - `tests/timeline.test.mjs` covers parsing (mute, rounding, bounds, junk).
  - `tests/film-render.test.mjs` checks the volume in the render description.
  - `tests/python/test_film_render.py` checks half level in the graph, a muted clip leaving the mix, and that out-of-range values are refused.
- **Status:** Built.

### 13.123 Reverse and boomerang

- **Why:** two of CapCut's quick clip effects creators reach for on short-form videos.
- **What:**
  - **Node:** `ArtifixReverse` (`comfyui/artifix_nodes/reverse.py`) runs FFmpeg's `reverse`/`areverse`.
    - "reverse" plays the clip backwards, sound too.
    - "boomerang" plays it forward then backwards in one clip, twice as long.
    - Clips are read up to 60 s, since these filters hold the clip in memory; film clips are 15 s at most.
  - **Editor:** the Clip tools panel (13.121) gains Reverse and Boomerang cards. Either resets the clip's trims, which belonged to the old video, and a boomerang doubles the clip's planned length. The engine feature list shows them.
- **Verified:**
  - `tests/python/test_reverse.py` covers both plans and real renders of a brightening clip: reversed, it darkens; as a boomerang, it has twice the frames, peaks in the middle and keeps its sound.
  - `tests/reverse.test.mjs` runs that and `runReverse` against a stand-in ComfyUI (a 2 s boomerang from a 1 s clip).
- **Status:** Built.

### 13.124 Caption entrances

- **Why:** `docs/specs/video-editor.md` Phase C (text animation): captions and titles that just appear look flat next to CapCut's animated text.
- **What:**
  - **Choices:** each caption can have an entrance: Pop (grows in from 60% with a small overshoot), Fade (fades in, and out over its last 0.2 s) or Rise (slides up 4% of the frame while fading in), over 0.3 s or half the caption if shorter.
  - **Drawing:** `textMotion` (pure) gives opacity, size and rise at any moment. The compositor's `drawText` applies it, so the preview and the browser export match.
  - **Full-quality render:** the browser already draws captions as images. `captionFrames` now cuts each caption at every 0.05 s step of its entrance (and of Fade's exit) as well as at each spoken word, so the engine's overlays animate exactly like the preview.
  - **Editor and storage:** the caption editor has an "Entrance" choice, and the animation is stored on the caption (unset means none).
- **Verified:**
  - `tests/timeline.test.mjs` covers each curve's start, overshoot and end, the fade-out, short captions and parsing.
  - `tests/film-render.test.mjs` covers the entrance drawn in six 0.05 s steps and then held, the four fade-out steps, and no extra frames without an animation.
  - Pop and Rise were drawn in Chromium by the real `drawText` at 0.05, 0.15 and 0.3 s and checked by eye.
- **Status:** Built.

### 13.125 Freeze frame

- **Why:** CapCut's freeze frame: hold a moment (a reaction, a product shot) before the clip carries on.
- **What:**
  - **Button:** "Freeze frame" in the timeline's toolbar.
    - The compositor grabs the clip's picture at the playhead (`grabFrame`: the video drawn at its own size, without captions or grade) as a PNG, which saves to the library.
    - The clip is split at the playhead (when both halves are long enough), and a 2 s still clip with the new "hold" motion goes between the halves. Otherwise the still goes after the clip.
    - The still keeps the clip's Cast and scene, and is selected so its length can be changed.
  - **Hold motion:** "Hold still" is also offered for any still clip. `stillTransform` and the full-quality render (`zoompan` at zoom 1) both keep it still.
- **Verified:**
  - `tests/timeline.test.mjs` covers the hold motion, parsing, and a held still that plays.
  - `tests/python/test_film_render.py` checks the render keeps a held still at zoom 1.
  - `grabFrame` was run in Chromium on a two-clip film: at 4 s it returned the second clip's picture at 704×1280 as a PNG.
- **Status:** Built.

### 13.126 Timeline keyboard shortcuts

- **Why:** editing by mouse alone is slow; every desktop editor (CapCut included) has play, split and nudge keys.
- **What:**
  - **Keys:** with the timeline open:
    - Space or K plays and pauses; S splits at the playhead; F freezes the frame (13.125); C adds a caption.
    - Delete or Backspace removes the selected clip or caption.
    - ← and → move the playhead one frame, with Shift one second; Home and End go to the start and end; ? shows the list.
  - **Map:** `lib/films/shortcuts.ts` (pure) maps a key press to its action and keeps seeks inside the film. One table drives both the keys and the "Shortcuts" list, which the toolbar's Shortcuts button or ? opens.
  - **Left alone:** keys typed into a field or on a focused button, and Ctrl/Cmd/Alt combinations. Undo and redo stay with the film editor.
- **Verified:** `tests/shortcuts.test.mjs` (every key, fields and modifier combinations ignored, seeks clamped at both ends, the list covering every action once).
- **Status:** Built.

### 13.127 Record your own voiceover

- **Why:** CapCut's voiceover. Not every creator wants a generated voice (13.80), or can pay credits for one; their own voice is free.
- **What:**
  - **Recording:** each clip's narration gets "Record your voice" beside "Make voice". The browser records the microphone (echo cancellation and noise suppression on) for up to 60 s.
  - **Processing:** the take is decoded, mixed to mono at 24 kHz through an OfflineAudioContext, and trimmed of the silence before and after the voice (`trimSilence`, 20 ms RMS windows, 0.15 s kept on each side).
  - **WAV:** it is written as 16-bit WAV (`encodeWav`, about 48 KB per second), the audio type the upload contract takes.
  - **Keeping a take:** the user plays the take back, then "Use this take" saves it to the library as the clip's narration, so captions from narration (13.94), ducking and both exports pick it up. "Record again" and discard are there too.
  - **Microphone refused or silent:** both say so in words.
  - **Rendering:** the recorder only appears in browsers that can record, decided without a server/browser mismatch.
- **Verified:**
  - `tests/voiceover.test.mjs` covers the WAV header, which FFmpeg reads as mono 16-bit 24 kHz, clipping, and silence trimming.
  - The whole path ran in Chromium with its fake microphone: 1.5 s of WebM/Opus decoded, resampled, trimmed to the 0.9 s with sound and encoded to a 43 KB WAV.
- **Status:** Built.

### 13.128 Export size: 720p, 1080p or 4K

- **Why:** every export was 720p (13.82). Creators want 1080p for the platforms, 4K for the sharpest copy; low-power PCs and slow connections want the light 720p.
- **What:**
  - **Choice:** the export panel has a Size choice: 720p, 1080p (default) and 4K. 4K is offered only with the Your PC engine, since recording 4K in a browser tab is too heavy.
  - **Sizes:** `exportSize` makes the frame from the film's shape: the short side is 720, 1080 or 2160 pixels, a square film gets 4/3 of that as before, and every side is even.
  - **Browser export:** records at the chosen size up to 1080p, with a bitrate to match (`exportBitrate`: 6, 10 or 35 Mbit/s).
  - **Full-quality engine render:** renders at the chosen size, and the caption images are drawn at it. The largest frame (3840) is inside the node's limit.
  - Each size says in one line what it is for.
- **Verified:** `tests/film-export.test.mjs` (720p equals the old sizes; 1080p and 4K per shape; even and within the limit; the browser stops at 1080p; bitrates rise with size).
- **Status:** Built.

### 13.129 Brand logo on every frame

- **Why:** businesses and creators put their logo on every video (a common ask of CapCut users); without it they edited it in elsewhere.
- **What:**
  - **Settings:** a film can have a logo: one of the user's images (checked as theirs on save like every other film file), a corner (top-right by default), a width of 8–30% of the frame's short side, and an opacity of 20–100% (`parseLogo`).
  - **Placement:** `logoRect` (pure) places it with a 3% margin, inside the platform's safe area on TikTok, Reels and Shorts films.
  - **Preview and browser export:** the compositor draws it on every frame, under the captions.
  - **Full-quality render:** the browser draws it into one full-frame image held for the whole film, overlaid before the captions, so the engine needs no change.
  - **Editor:** the timeline's film settings have a Logo section with a picker, corner, size and opacity.
- **Verified:**
  - `tests/timeline.test.mjs` covers parsing and clamping, corner placement with margins, and the TikTok safe area at the bottom-right and top-left. It also checks that a film keeps its logo, or none, through validation.
  - The compositor drew a logo bottom-right on a TikTok film in Chromium; checked by eye.
- **Status:** Built.

### 13.130 Caption colour and font

- **Why:** every caption was white sans-serif; creators match captions to a brand or a mood.
- **What:**
  - **Colour:** white (default), yellow, red, cyan or black. Each has an outline that reads over any picture: dark for light colours, white for black.
  - **Font:** Clean (system sans, default), Classic (serif), Rounded, Bold condensed or Typewriter. These are system font stacks, so nothing is downloaded and the user's own device draws them. Where a face is missing, the stack falls back.
  - **Highlight:** the spoken-word highlight of word-by-word captions turns white on yellow captions. Labels keep their dark box, and a black label is drawn white on it.
  - **Drawing:** `drawText` draws all of it. The full-quality export uses the same browser-drawn images, so every output matches.
  - **Editor and storage:** the caption editor has Colour and Font choices. The defaults are not stored.
- **Verified:**
  - `tests/timeline.test.mjs` covers parsing (defaults not stored, junk dropped) and the highlight on yellow.
  - Every colour and font was drawn in Chromium and checked by eye. Rounded and condensed fell back to sans on the Linux test machine, as their stacks intend.
- **Status:** Built.

### 13.131 Caption style presets

- **Why:** with looks, colours, fonts and entrances (13.103, 13.124, 13.130), styling every caption one by one is slow; CapCut offers one-click caption styles.
- **What:**
  - **Presets:** a "Caption style" row under the timeline's one-click row offers five, each a look, colour, font and entrance together:
    - TikTok bold: word by word, bold condensed, pop;
    - Karaoke: word by word, yellow, rounded;
    - Cinematic: classic serif subtitles that fade;
    - News: boxed labels that rise;
    - Minimal: plain white subtitles.
  - **Applying:** `applyCaptionPreset` (pure) restyles every caption (plain, word by word, label). Titles keep their look, and every caption keeps its words, times and place. A preset resets what it does not set to the default. Undo restores the old looks.
  - The row shows once the film has captions.
- **Verified:** `tests/smart-edit.test.mjs` (titles untouched, the preset's fields applied and the others cleared, positions kept, unique ids, every preset a valid caption after parsing).
- **Status:** Built.

### 13.132 Review fixes: preview refresh, and overlays as one image sequence

- **Why:** a review of the recent editor and engine work found two bugs a real user would hit.
  1. The preview's rebuild key left out each clip's duration, speed and sound level, so changing a clip's speed (13.119), sound (13.122) or a still's length (13.125) did not refresh the preview.
  2. The full-quality render gave FFmpeg one input per caption image. Word-by-word captions (one image per word) and entrances (seven steps each) make hundreds. That breaks Windows' 32,767-character command line, and the node also refused more than 200 overlays.
- **What:**
  1. The rebuild key includes duration, speed and volume.
  2. The browser cuts the film into stretches where what shows stays the same (`overlaySegments`), draws everything on screen in each stretch (logo and captions together) into one image, and uploads each distinct image once.
     - The node writes those stretches as an FFmpeg concat list, with a transparent frame of the film's size in the gaps, and reads it as one input, so the command stays short however many captions there are.
     - Overlays that overlap (from an older page) still take the old path.
     - The node accepts up to 5,000 stretches.
- **Verified:**
  - `tests/python/test_film_render.py` covers the concat list (gaps, quoting, the repeated last file) and overlap detection. A real render of 300 stretches between 1 s and 2 s shows white only there, with a command under 4,000 characters.
  - `tests/film-render.test.mjs` covers the segments (what shows at once, gaps with a logo, never overlapping); its end-to-end export now goes through the sequence.
- **Status:** Fixed.

### 13.133 Review fix: cut to the beat and speech captions follow clip speed

- **Why:** the continued review found two one-click edits still converting between film time and video time as if every clip played at 1×. Clip speed (13.119) made that wrong.
  - On a 2× clip, "Cut to the beat" (13.94) trimmed the video at the wrong time and missed beats it could reach.
  - "Captions from speech" (13.117) put the words at twice their film time.
- **What:**
  - `fitToBeats` divides the reachable video by the clip's speed and multiplies the beat's film offset by it for the trim.
  - `captionsFromSpeech` divides each word's video offset by the speed.
  - Every other film/video conversion (render description, filmstrips, frame grab, compositor, drag-trim) was checked and already uses the speed.
- **Verified:** `tests/smart-edit.test.mjs`, on a 2× clip: a beat at 2.5 s cuts the video at 5 s and the clip ends on the beat; a word said 4 s into the video shows 2 s into the film.
- **Status:** Fixed.

### 13.134 Picture in picture

- **Why:** a face cam, a reaction or a product shot over the film is one of CapCut's most-used overlays; films had one picture at a time.
- **What:**
  - **Items:** a film holds up to 10 picture-in-picture items. Each is one of the user's videos or pictures (checked as theirs on save), with a start and end in film time, a corner, a width of 20–60% of the frame's short side, a rectangle or circle shape, and, for a video, whether its sound plays.
  - **Placement:** `pipRect` (pure) places it with a 4% margin inside the platform's safe area: a circle is square, a rectangle keeps the media's shape, and pixels are even.
  - **Preview and browser export:** the compositor plays each video in step with film time, holding its last frame when shorter than its stretch. It draws it cover-cropped into its box (round for a circle) under the logo and captions, and its sound goes through the mix at full or none.
  - **Full-quality render:** the browser reads each item's media size, places the box with the same `pipRect` and sends pixels. The node scales and crops to the box, cuts a circle with an alpha mask, shifts it to its start and overlays it during its stretch. A short video holds its last frame, and its sound is mixed in when on.
  - **Editor:** a "Picture in picture" panel in the timeline's film settings: add a video or picture at the playhead (3 s), then set times, corner, size, shape and sound, or remove it. Time edits keep the item valid instead of dropping it.
- **Verified:**
  - `tests/timeline.test.mjs` covers parsing (short, bad kind, clamping, the 10-item cap), boxes, items showing in their stretch, and a film keeping its items.
  - `tests/film-render.test.mjs` covers boxes in pixels in the render description, inside the safe area, and the files uploaded.
  - `tests/python/test_film_render.py` covers a real render: a round item red only in its box and stretch, holding its last frame, the circle's corner cut, its sound kept, and boxes outside the frame refused.
  - A round item over a film was drawn in Chromium by the compositor and checked by eye.
- **Status:** Built.

### 13.135 Picture in picture on the timeline tracks

- **Why:** picture-in-picture items (13.134) were only listed in their panel; the tracks did not show when they play.
- **What:** when a film has any, the timeline shows a row of bars at their times under the captions ("PiP 1", "PiP 2", marked as video or picture). Clicking one moves the playhead to its start, where the panel's "Add at" and preview show it. `docs/specs/video-editor.md`'s status now lists 13.130–13.135.
- **Verified:** typecheck, lint and build pass; the row reuses the caption track's layout (`pct`) and the playhead's `seek`.
- **Status:** Built.

### 13.136 Film cards on the Video Studio page

- **Why:** the films list was a row of titles; a creator with several films could not see which was which, or how far each had got.
- **What:**
  - **Cards:** the films page shows a grid of cards (one column on phones). Each card has the film's first frame in the film's own shape (or "No frames yet"), the shape and platform as a badge, the title, and "N of M clips made · S s" with a progress bar.
  - **Edited date:** the date it was last edited, as a date only, since the server cannot know the viewer's time zone.
  - **Summary:** `filmSummary` (pure) gives the picture, clips made (a video or a still with motion) of all clips, and the planned length.
- **Verified:** `tests/films.test.mjs` (first frame found, videos and moving stills counted as made, length rounded, an empty film). Typecheck, lint and build pass. The page needs a signed-in database session, so it was not opened in a browser here.
- **Status:** Built.

### 13.137 Duplicate a film

- **Why:** to try a different edit (another music, another caption style, a shorter cut) without losing the original.
- **What:**
  - **Action:** `duplicateFilm` copies one of the user's films (every clip, file, caption and setting) into a new film titled "Copy of …", within the title limit. It counts against the film limit and the film-creation rate limit. Another user's film answers "not found". The files are already the user's, so nothing is copied in storage.
  - **Editor:** a Duplicate button beside Delete saves unsaved changes first, then opens the copy.
- **Verified:** typecheck, lint and build pass. `tests/films-owned.test.mjs` gains the copy (new id, title, settings kept), "not found" for another user, and signed out. It runs against MongoDB where available; it skips in this sandbox, which cannot download MongoDB.
- **Status:** Built.

### 13.138 Music fade in and out

- **Why:** music that starts and stops at full level sounds cut off; every editor fades it.
- **What:**
  - **Mix:** the film's audio mix gains a music fade in and fade out, 0–5 s each in half seconds (unset means none). The Music mix section has a slider for each.
  - **Level:** `musicFade` (pure) gives the fade at any moment, and `musicGainAt` multiplies the music's level (ducked or not) by it. The compositor uses it every frame, so the preview and the browser export fade.
  - **Full-quality render:** gets the fades in the description and applies `afade` in and out on the music.
- **Verified:**
  - `tests/timeline.test.mjs` covers parsing and clamping, the curve at start, middle and end, the fade with ducking, and no fade-out without a known length.
  - `tests/film-render.test.mjs` covers the fades in the description.
  - `tests/python/test_film_render.py` covers `afade` in and out at the right times.
- **Status:** Built.

### 13.139 Title cards

- **Why:** films open with a title and close with a call to action; making a plain coloured clip for that meant leaving the editor.
- **What:**
  - **Making one:** "Title card" in the timeline's toolbar opens a small form: the title (the film's title to begin with), a background (Black, White, Night or Sunset, as a soft gradient) and Opening or Closing.
  - **The card:** the background is drawn in the browser at the film's shape, saved to the library, and becomes a 3 s still clip with the hold motion (13.125). The title goes over it as an ordinary caption (big title, pop entrance, black on the white card), so it stays editable.
  - **Placement:** `withTitleCard` (pure) adds the card at the end, or at the start with every caption and picture-in-picture item moved 3 s later so they keep their place against the clips.
- **Verified:** `tests/smart-edit.test.mjs` (opening: card first, its title at 0–3 s, the rest moved 3 s; closing: card last, its title after the old end, nothing moved; the original untouched). A closing card uses the film's real length once the clips have loaded, not the planned one.
- **Status:** Built.

### 13.140 Face pass for best video (2026-10-31)
- **Why:** the owner saw eyes with extra layers that moved oddly in best video. At 480p each eye of a medium shot is about 13 px wide; Wan draws blobs with doubled lids that change every frame, and the upscale sharpens them into layered, shimmering irises.
- **What:** `ArtifixVideoFaceCrops` / `ArtifixVideoFacePaste` (video_face.py): YuNet follows the main face through the decoded clip in one smoothed, fixed-size square per frame, scaled to 512 px; `applyVideoFace` redraws that crop clip with the low-noise expert (Lightning, NAG) from step 2 of 4, from the same square of the sharp start image and a face prompt, smooths it like the clip and pastes it into the finished frames with a soft edge. On for best video when the nodes are installed. Also: "tracks"/"trucking" count as camera moves (13.122).
- **Tested** on the raincoat shot, same seed, through `localWorkflow`: round irises, single lids, the same eyes frame to frame, freckles and expression kept, no visible seam; camera path 34 px; 21 min for 5 s (the pass adds about 4 min).
- **Status:** Built.

### 13.141 MiniMax H3 on Your PC, at 8 GB settings (2026-10-31)
- **Owner's ask:** video with MiniMax H3 on the PC engine, even at its lowest settings, as SimpliGen offers it.
- **What:** the engine panel gets "Video model": Wan 2.2 or MiniMax H3 (with sound), kept per viewer (`useEnginePrefs.videoModel`). With H3, `localJobFor` uses the official H3 workflows (13.53): image to video from a start frame, or text to video without one (Wan still needs a frame). Sizes for 8 GB cards: Fast 640×352 for about 3 s (73 frames), Best 832×480 for about 5 s (124 frames), 24 fps on H3's 32 px grid and 17k+5 frames. SimpliGen's lowest tier is a Q3 GGUF that needs a third-party loader pack; we run the official pruned int8 files, streamed from disk on small cards. The panel says H3's licence does not cover the EU, UK, US or South Korea.
- **Models:** the owner approved the download (2026-10-31): diffusion model `minimax_h3_fl2va_pruned_int8_convrot` (21 GB), encoder `qwen3vl_32b_minimax_h3_nvfp4_awq` (15.7 GB), video VAE (2.8 GB) and audio VAE (0.6 GB) from huggingface.co/Comfy-Org/MiniMax-H3.
- **Tested** on the owner's RTX 4060 (8 GB, 16 GB RAM), fast 640×352, 3 s: text to video (fox in snow) 3½ min; image to video (the raincoat shot) finished too, its 23 min included waiting behind another render. Both have sound. Not yet run at Best (832×480, 5 s).
- **Status:** Built.

### 13.142 Character builder: portrait options and a character sheet (2026-10-31)
- **Owner's ask:** a character builder like SimpliGen's: create a character, then pictures and videos of it, also from a reference image.
- **What:** on `/cast/[id]`, a character with no images yet gets four portrait options from its traits (`PORTRAIT_OPTIONS`), to keep the one that looks right with "Add to". A new "Character sheet" step makes six views of the kept face (front, three-quarter, profile, smiling, serious, full body; `sheetPlanes`) with the character's images as references on a plain background, to add back as identity images. Your PC now runs every plane of a build in turn, stopping on an error or cancel. Uploading a reference image and making pictures and videos of it were already there (13.78, 13.81).
- **Status:** Built. Typecheck, lint and tests pass; not yet clicked through in the browser.

### 13.143 Max quality on Your PC: best video at 576p (2026-10-31)
- **Owner's ask:** "Add a Max option" after comparing the park shot at 480p and 576p.
- **Why:** at 480p a walking man's hands are a few dozen pixels: the hand on the leash and the free hand changed shape over the first second. At 576p (1024×576) both kept their shape; the clip took 40 min instead of 21.
- **What:** the engine panel's Speed gets "Max (slow, video 576p)". `localJobFor` runs Max as Best (motion steps, NAG, face pass, upscale, smoothing) with Wan 14B at 1024×576, 576×1024 or 768×768. Images are the same on Max as on Best. H3 on Max renders at 1024×576 too: in the chef test the background cook kept his arms and apron (warped at 832×480); 15 min instead of 9 per 5 s.
- **Status:** Built; tests pass.

### 13.144 Auto video model on Your PC: H3 from words, Wan from a picture (2026-10-31)
- **Why:** on the owner's RTX 4060, MiniMax H3 made the cleanest clip so far from words alone (a fox in snow, 3½ min fast, 9 min Best), but the raincoat woman from a start image looked bad next to Wan with the face pass (owner's review).
- **What:** "Video model" gets Auto, the new default: H3 when there is no start frame, Wan 14B (motion steps, NAG, face pass) when there is. H3 and Wan stay pickable. A PC whose ComfyUI does not list the H3 model (`engineHasH3`, `/object_info/UNETLoader`) uses Wan.
- **Status:** Built; tests pass. Testing continues.

### 13.145 The upscale blend frame by frame, so H3 clips finish at 1080p (2026-10-31)
- **Why:** H3 at Best with the 1080p upscale and smoothing (124 frames, 247 after smoothing) failed in ComfyUI's `ImageBlend`: it needed 6.3 GB at once on top of what a 16 GB PC already held.
- **What:** `ArtifixUpscaleFrames` takes an optional `strength`: each frame is blended with a plain bicubic resize as it is made (30%, 13.113). When the installed node has the input (`object_info`), `applyUpscale1080` sets it and leaves out `ImageBlend` (`upscaleInNode`); an older node keeps `ImageBlend`.
- **Tested:** the H3 fox at Best, through `localWorkflow`: 1920×1108 at 48 fps with sound in 19 min on the RTX 4060, crisper fur than the plain 480p, no halos.
- **Status:** Built.

### 13.146 Character ages hold: a number of years, and young faces without "pores" (2026-10-31)
- **Why:** four portrait options for a character in her twenties ranged from 20s to 40s (owner's review). The prompt said "in their twenties", and the photo brief's "realistic skin with natural texture and pores" aged faces.
- **What:** each age trait becomes one age in years (19, 25, 35, 45, 55, 65). Under 30 the character is "young … years old, youthful face", and `enhancePhotoPrompt` leaves out "texture and pores" for 18–29-year-olds; older characters keep it.
- **Tested** on the same four seeds with Z-Image on the owner's PC: "in their twenties" → 20s to 40s; "25 years old" alone → mid-20s to about 35; with "young … youthful face" and no pores line → all four early-to-mid 20s.
- **Also verified** on the real `/cast/[id]` page (local, signed in, Your PC): four portrait options in ~30 s each, "Add to" and Save keep one, and the character sheet's views (front, three-quarter, profile, smiling, serious) all keep the kept face. Sheet views took 1½–40 min each: Qwen Image Edit (~20 GB) swaps on 16 GB RAM.
- **Status:** Built.

### 13.147 Reference pictures in 4 steps: Qwen Image Edit with its Lightning LoRA (2026-10-31)
- **Why:** character-sheet views, looks and shots (Qwen Image Edit 2511 from a reference) ran 20 steps on Your PC: 1½–40 min a picture on the owner's RTX 4060 with 16 GB RAM.
- **What:** when the user's ComfyUI lists `Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors` (lightx2v, Apache-2.0, 0.85 GB; owner approved the download 2026-10-31), `applyEditLightning` puts it on the diffusion model and runs 4 steps at CFG 1, as the model card does. Optional: without the file, the 20-step graph runs as before.
- **Tested:** the same sheet view (three-quarter) from the same kept face and seed: 4 steps 134 s, 20 steps 590 s; same face and freckles, slightly crisper.
- **Status:** Built.

### 13.148 Outfits on Your PC: the face and an outfit (or place) as references together (2026-10-31)
- **Owner's ask:** upload an outfit picture and have the character wear it, in pictures and in videos made from them, on Artifix's own engine.
- **Why:** Your PC gave Qwen Image Edit one reference only, so a look's outfit, a shot's location and products were dropped (the Cast "look" and "outfit" already worked on Artifix cloud, 13.78).
- **What:** `pickReferences` takes the first picture of each Cast member (face first, then the outfit, a location, a product; up to three); `applyMoreReferences` loads the extra pictures and gives them to both Qwen prompt encoders as image2 / image3; `runLocalJob` uploads them. With more than one reference the prompt adds `ONE_PERSON` (the first picture is the person, the others what to use; show the person once). A video made from the result keeps the outfit, since it starts from that frame.
- **Tested** on the owner's reference character (Nikkita, made-up, GPT Image 2.5) with our own Z-Image outfit pictures (a sheer white summer dress over a black bikini, 36 s): Nikkita in a botanical garden in the dress and a straw hat, alone, her face kept, 97 s (4-step Lightning). Two pictures of her face together made the model draw her twice, so the same member never goes in twice.
- **Status:** Built. Next: face repair on reference shots (small faces in full-body shots come out soft).

### 13.149 Upload outfit pictures straight onto a shot (2026-10-31)
- **Owner's ask:** an option to upload reference photos of outfits on our engine and have the character wear them, in videos too.
- **What:** the Cast page's "Shoot a scene" step gets "Outfit pictures" (up to three, uploaded or picked from results). They go in right after the character's face (`ShotInput.outfitImages`), and the prompt asks to dress the person in that outfit exactly. On Your PC the face and the first outfit picture go to Qwen Image Edit together (13.148); on Artifix cloud all references go to Nano Banana. "Make it move" on the shot keeps the outfit, as the clip starts from that frame. No Outfit member has to be made first.
- **Status:** Built; tests pass; the field shows on the local page.

### 13.150 Reference pictures of people read as candid phone photos (2026-10-31)
- **Why:** the owner's target is GPT Image 2.5 (their Nikkita set). Our garden shot of her in a sheer summer dress looked like an AI postcard (bright, saturated, too clean) and the dress gave her a rounded belly.
- **What:** `enhanceEditPrompt` adds `CANDID_PHOTO` (a friend's unedited iPhone photo: soft daylight, muted true colors, real skin, fabric that drapes, natural proportions, everyday imperfections) to Your PC's Qwen Image Edit prompts that show a person.
- **Tested** on the same shot and seed: the belly went, colors and light turned natural, tourists appeared far behind, she laughs mid-step. A Z-Image img2img pass on top was also tried: at denoise 0.3 a little more skin and straw texture (+55 s), at 0.45 it changed her face; not shipped.
- **Next:** her face is small and soft in full-body shots (~1 MP); higher resolution and face repair on reference pictures.
- **Status:** Built.

### 13.151 A Heritage trait, so no model redraws a character as someone else (2026-10-31)
- **Why:** the owner's Southeast Asian reference character came out with a double chin and, after a text-led Z-Image pass, as an older white woman (owner's review): the character's description named age, skin, hair and eyes, but not heritage, so text-led steps fell back to a default face.
- **What:** `CHARACTER_TRAITS` gets Heritage (East Asian, Southeast Asian, Filipino, South Asian, Middle Eastern, Black, Latino, white, Pacific Islander, mixed-race), optional like every trait; `describeCharacter` names it before the presentation ("a young slim Filipino woman, 25 years old").
- **Tested** on the garden shot (Nikkita, her car selfie and our dress picture, 4-step Your PC, ~70 s each): laughing and soft-smile versions both keep her face, heritage and slim build, and the dress now matches the outfit picture (closed V-neck dress with the slit).
- **Status:** Built.

### 13.152 Photo pass on best reference pictures: Z-Image texture, the person's face kept (2026-10-31)
- **Why:** the owner's review of the garden shot: right face and dress, but the background looked plastic (flower beds like a render). Qwen Image Edit draws people well and scenes too clean.
- **What:** on Best, a Qwen Image Edit picture on Your PC gets `applyPhotoPass`: Z-Image redraws the whole picture from it at denoise 0.55 with the same prompt, then `ArtifixFaceCrops` cuts the faces from the edit and `ArtifixFacePaste` puts them back with a soft edge. On when the PC has Z-Image and our face nodes (`engineHasPhotoPass`).
- **Tested** on the same garden shot and seed: 20 full Qwen steps (10 min) softened colors but stayed smooth; the photo pass at 0.4 and 0.55 gave real gravel, petals and leaves with her face unchanged (+55–80 s). A text-led pass without the face paste had turned her into someone else (13.151). Then through `localWorkflow` on a new scene (Nikkita at a Paris café terrace in our dress and straw hat): natural light, real chairs and crowd, her face and hands right, 121 s on the RTX 4060.
- **Status:** Built.

### 13.153 Hand repair on best reference pictures (2026-10-31)
- **Why:** after the photo pass (13.152) the owner saw distorted fingers on Nikkita's hand at the Paris café; hand repair only ran on pictures drawn from scratch.
- **What:** with the Impact Pack's detailer and `hand_yolov8s` installed, `applyPhotoPass` ends with a FaceDetailer on hands (Z-Image, denoise 0.45, 12 steps). A face redraw was tried too (Z-Image at 0.3 and 0.45: real pores) but the owner judged only the pasted face "exactly like her", so faces stay as pasted.
- **Status:** Built; tests pass. Timing of the 12-step version on the RTX 4060 is being measured.

### 13.154 The photo pass on Krea 2 Turbo (2026-10-31)
- **Why:** the owner compared the same Paris café shot of Nikkita with the photo pass on Z-Image and on Krea 2 Turbo (13.77, already installed) and picked Krea 2: softer, camera-like light and more depth in the background.
- **What:** `applyPhotoPass` redraws with Krea 2 Turbo (8 steps, CFG 1, euler) at denoise 0.5, faces from the edit pasted back as before; the hand detailer uses the same model at 8 steps. On when the PC lists `krea2` and our face nodes.
- **Tested:** the Paris shot, 141 s on the RTX 4060.
- **Status:** Built.

### 13.155 Engine power: a bigger card renders bigger video (2026-11-01)
- **Why:** the owner plans to upgrade from the RTX 4060 (8 GB) and wants the engine to scan the PC and change power with one click, so a 16 GB or 32 GB card is not held to 8 GB settings.
- **What:** an Engine power choice on Your PC: Auto (default), Standard (up to 11 GB), High (12–23 GB), Ultra (24 GB+). Auto reads the card's video memory from ComfyUI's `/system_stats` (`readVramGb`, `powerForVram`); the panel scans when Your PC is picked, names the level it found, and warns when a manual pick is above the card. Each step up renders video one native size larger for the same Speed: Wan 14B 480p → 576p → 720p, MiniMax H3 640×352 → 832×480 → 1024×576 → 1280×704 (and a full 5 s clip once above the lowest size). Standard is the 8 GB behaviour unchanged; images, models and passes are the same on every level.
- **Tested:** unit tests for the levels and sizes. High and Ultra are not run on real 12 GB+ cards yet; 720p on the 4060 is the hours-long case 13.99 ruled out.
- **Status:** Built.

### 13.156 MiniMax H3 in 6 steps with LoRAtech's turbo and realism LoRAs (2026-11-01)
- **Why:** the owner asked to copy LoRAtech's workflows (his "MM Director" and "Face Refine" files) and get close to his results on the 8 GB card. His H3 graph runs 6 steps where ours ran 20, with realism LoRAs for people, and H3 people from a picture were our weak spot (13.144).
- **What:** `applyH3Turbo` puts his chain between H3's model and its sampler: the v4 turbo LoRA (larryvrh/MiniMax-H3-Turbo-Lora), PlagueKind's `H3AdaLNLoRAFix` in `port` mode (ComfyUI otherwise skips the LoRA's AdaLN weights on the pruned model), better-motion 0.75, realism-people 0.75 and facial-realism close-up 1.0, `MiniMaxH3SigmaShift` 12/3, Comfy Kitchen int8 attention, er_sde at 6 steps. On when the PC lists the four LoRAs and the three nodes; otherwise H3 runs as before.
- **Tested:** same prompt and seed at 832×480, 124 frames on the RTX 4060: 245 s with the chain against 609 s at 20 steps. The face stays clean and steady; at 20 steps it smeared mid-laugh. The 20-step street was busier. LoRAtech warns turbo costs audio quality most; not yet judged by ear. The raincoat picture through H3 image to video (the shot 13.144 judged worse than Wan) took 202 s: she stays the same person, looks up and smiles, and the camera holds; the old H3 clip changed her face and drifted. Auto still sends pictures to Wan until the owner compares.
- **Status:** Superseded by 13.159 (turbo hissed the sound).

### 13.157 H3 from a picture uses lightx2v's first-frame turbo LoRA (2026-11-01)
- **Why:** the owner found the raincoat clip from 13.156 "creepy and looks still". It measured 0.29 mean frame-to-frame change. LoRAtech pairs the v4 turbo with text and reference video, and lightx2v's `minimax_h3_fl2v_turbo_4step_v1.1_768p` (shift 6/3, 6 steps) with first-frame video.
- **What:** `applyH3Turbo` takes the lightx2v LoRA at sigma shift 6 for `minimax-h3-i2v`; text to video keeps v4 at 12. The realism LoRAs, AdaLN fix, attention and er_sde stay. On only when the PC has both turbo LoRAs.
- **Tested:** the raincoat picture with a livelier prompt, 216 s on the RTX 4060: 3.77 mean frame-to-frame change (13× the v4 clip). She laughs, pulls her hood back, and people with umbrellas pass. Auto still sends pictures to Wan (13.144) until the owner compares.
- **Also tried:** LoRAtech's H3 Face Refine (his FL2VA subgraph without the audio-lock node, which needs a pack we lack). It adds about 3 min and sharpens only the largest face a little. Not built.
- **Status:** Superseded by 13.159 (turbo hissed the sound).

### 13.158 A video's emotion holds to the end unless the prompt changes it (2026-11-01)
- **Why:** in the raincoat clip from 13.157 (four actions in one prompt), the woman dropped her phone, pulled her hood back, then frowned after smiling. Retried with one action and "keeps smiling until the end", she kept her phone and was still smiling at the last frame (`h3-raincoat-one-action.mp4`). The owner asked for that as a rule for every emotion, unless the prompt asks for a change.
- **What:** `tunePrompt` for video (Wan and H3) adds "The expression stays the same until the end." when the prompt names exactly one feeling (smile, worry, calm, fear and so on), no change words ("then", "turns", "fades", "suddenly"…), and no "until the end" of its own.
- **Also:** prompt one main action per 5 s clip. Several actions made H3 rush them; "lowers her phone" became a drop.
- **Status:** Built.

### 13.159 MiniMax H3 drops the turbo LoRAs: realism LoRAs at 10 steps, clean sound (2026-11-01)
- **Why:** the owner heard the raincoat clip's rain as static. Measured as spectral flatness (0 a pure tone, 1 white noise) on the same picture, seed and prompt: turbo 0.65 at −43 dB, the same with a fuller sound prompt 0.65, turbo with audio shift 1 or 8 0.56/0.61; no turbo at 20 steps 0.31 at −26 dB. LoRAtech warns turbo costs audio most.
- **What:** `applyH3Realism` replaces 13.156/13.157's turbo chain: the better-motion (0.75), realism-people (0.75) and facial-realism (1.0) LoRAs, Comfy Kitchen int8 attention, the template's res_multistep sampler at 10 steps. No turbo LoRA, AdaLN fix or sigma shift. For words and pictures alike. On when the PC lists the three LoRAs and the attention node.
- **Tested:** the raincoat picture with the one-action prompt, 264 s on the RTX 4060 (turbo 216 s, the old 20 steps 609 s): flatness 0.30 at −25 dB, natural motion (1.47 mean frame change), she smiles and keeps smiling.
- **Supersedes:** the turbo parts of 13.156 and 13.157.
- **Status:** Built.

### 13.160 Auto sends pictures to MiniMax H3 while the owner tests it (2026-11-01)
- **Why:** after 13.159 the owner wants every clip on Your PC through H3 for now, Auto staying the default.
- **What:** on Auto, `localJobFor` picks H3 for words and pictures alike; the Wan chip still forces Wan. Revisit once H3 is judged (it replaces 13.144's picture rule).
- **Status:** Built (temporary).

### 13.161 MiniMax H3's sound through a hiss filter (2026-11-01)
- **Why:** after 13.159 the owner still heard static under the rain, less than with turbo. FFmpeg's FFT denoiser on the raincoat clip at 12 dB took the hiss and most of the rain; the owner picked 7 dB by ear over 4 (hiss left) and 12.
- **What:** our node `ArtifixCleanAudio` (`comfyui/artifix_nodes/audio_clean.py`) pipes the decoded sound through `highpass=f=40,afftdn=nr=7:nf=-45:tn=1` as raw float and back at the same length; `applyCleanAudio` puts it between H3's audio decode and the video writer when the PC lists the node.
- **Tested:** on the raincoat audio the node keeps level and length (−25.2 → −25.4 dB, 227,204 samples). A live 640×352 H3 run through the node succeeded; that short clip's own sound was quiet (−50 dB).
- **Status:** Built.

### 13.162 Shot director for long videos; prompt tidy keeps sentence spaces (2026-11-01)
- **Why:** the owner wants an AI that writes prompts, above all for long videos. The 30 s tests showed what a segment prompt needs: one action, an opening that matches the last frame, a story that moves on, the same character text, and no actions H3 draws badly.
- **What:** `lib/local-ai/shot-planner.ts`: `planShots` asks the local AI (Ollama, Qwen3-VL 8B, JSON schema output) for one beat per 10 s segment (opening, action, ending, camera, sound) and re-plans when a beat names a known-bad action (sand, bare feet, stairs, clothes on or off, acrobatics). `composeShot` writes each prompt in code: "Facial Realism.", style, the character word for word, opening, action, camera, through `tunePrompt` (emotion hold), then the sound. Not yet wired into a page.
- **Fixed:** `tunePrompt`'s comma tidy also removed the space after every full stop ("She waves.He laughs.") in every tuned prompt. The emotion hold (13.158) no longer treats a body turning ("she turns and walks") as a change of feeling.
- **Status:** Built (planner); page and Motion Director wiring next.

### 13.163 Long videos with LoRAtech's Motion Director: what works on 8 GB (2026-11-01)
- **Why:** the owner wants 30 s now and minutes-long videos next. Three-segment chains were tested on the RTX 4060, same boardwalk story each time, each reviewed by the owner.
- **Found:**
  - Chaining separate 10 s clips from each last frame: joins matched frame-for-frame, but motion restarted at each cut (visible), and hair and colour drifted. Crossfading the joins ghosted (two images). Colour matching each segment to its first frame fixed the tint.
  - The Motion Director (j955229, 22 frames of motion and the audio carried over, colour re-anchor, VRAM cleared between segments): smoother joins, 30 s in 34 min at 832×480, 10 steps. Reference mode (ref2va, her face as a reference in every segment) kept her hair and face steadier and, with "the camera tilts down with her", kept her face in frame as she sat.
  - Still wrong: arms, hands and quick movements warp (sitting down, taking out a phone). 20 steps did not fix it. 1024×576 in reference mode does not fit 8 GB (28 min a step); it waits for High or Ultra engine power (13.155).
  - The Director pack calls ComfyUI's MiniMaxH3ReferenceToVideo with positional arguments ComfyUI no longer accepts; patched to keyword arguments on the owner's PC and in the installer (13.164).
- **Next:** the same story with slow, simple actions (hands on lap, phone in both hands) to see if calmer motion stops the warping; then the shot director (13.162) writes that way for every segment.
- **Status:** Testing.

### 13.165 A ComfyUI workflow library for the free engine: licensed workflows only (2026-11-03)
- **Why:** the owner wants the clean ComfyUI workflows he uses to reach Artifix users, on the site and through the installer, while explicit workflows stay on his own PC.
- **What:** `public/engine/workflows/` holds the shared files; `lib/engines/workflow-library.ts` lists each one (what it does, how to use it, the models and add-ons it needs, its maker's credit and licence). The signed-in `/workflows` page shows them with a download button each; the engine page links to it. First two: **Krea 2 picture** (ours) and **Krea 2 Identity Edit** (Lars Bouaraba's comfyui-krea2edit example, Apache 2.0; its LoRA path changed to the bare file name). `tests/workflow-library.test.mjs` checks every file is a ComfyUI graph that loads exactly the models it lists.
- **Licences checked:** Identity Edit **v1.2** LoRA is a Krea 2 derivative under the Krea 2 Community License (commercial use allowed under Krea's terms; LICENSE.pdf ships beside the workflow). The **V2** identity and general-edit LoRAs are non-commercial only (commercial use needs a written licence from l.bouaraba@gmail.com), so Artifix does not ship them. LoRAtech's and the H3/Wan long-form workflows belong to their makers and stay out until each maker agrees in writing.
- **Installer (for the terminal session; `installer/` is edited there):** add the node pack `comfyui-krea2edit` (zip of commit 13ef60f20828949becada815d3cbc371eb5ccaab, renamed to `comfyui-krea2edit`, no pip), the LoRA `krea2_identity_edit_v1_2.safetensors` from `https://huggingface.co/conradlocke/krea2-identity-edit/resolve/main/krea2_identity_edit_v1_2.safetensors` (1,828,256,432 bytes) into `models/loras/`, both in the `aiofm` group beside Krea 2, and a step that downloads every file listed in the library from `{SiteOrigin}/engine/workflows/` into `ComfyUI/user/default/workflows/Artifix/`.
- **Status:** Built. Installer: parts `krea2edit` (commit 13ef60f2, lbouaraba/comfyui-krea2edit), `krea2-identity-lora` and `workflow-library` (kind `workflows`, files listed in the manifest; `tests/workflow-library.test.mjs` fails if they drift from the library, or if a listed model or add-on has no installer part). The step was run against the live site: all three files arrived identical to `public/engine/workflows/`.
