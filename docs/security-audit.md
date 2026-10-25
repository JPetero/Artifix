# Security audit (Phase 8)

**Date:** 2026-10-25. **Scope:** brief §10 and the vibe-security checklist (exposed keys, broken access control, client-side trust, payment-flow integrity), over the whole app as built in Phases 1–8, plus the Phase 8 owner additions (GPT Image 2.5 token reserves, admin/support two-factor sign-in, SMS lockout recovery, support role). Decisions: 13.35 (hardening), 13.36 (token reserves), 13.37 (two-factor and support).

Method: every server action (`"use server"` files) and route handler (`app/api/**`, `app/media/**`) was read for its auth, ownership, input validation and rate limit; the webhook, ledger, payout and affiliate code paths were read end to end; the Playwright suite (`pnpm e2e`) exercises the cross-user and pending-session cases against the running app.

## Findings

| # | Severity | Finding | Status |
| - | - | - | - |
| F1 | High | **Pending two-factor sessions kept their user on the server.** next-auth's server-side `auth()` returns `{ user: <adapter user>, ...session }`, so a session callback that omitted `user` for a "2FA pending" session still yielded the user to `getCurrentUserId()`: route handlers answered as signed in. Found by the E2E pending-session case while building 13.37, before it shipped. | Fixed: the callback returns `user: undefined` explicitly, and `readSession()` in `lib/auth/current-user.ts` drops any pending session (one central place). E2E `accounts.spec.ts` asserts 401 on the routes, "Sign in" from server actions and redirects on pages. |
| F2 | Medium | **Payout double-pay after unanswered provider calls.** After 5 network failures, or a refusal following an unanswered call, a payout was marked `failed`, which returns the funds; but an unanswered call may have been accepted (Stripe idempotency keys also expire after 24 h), so the next withdrawal could pay the same funds twice. | Fixed (`lib/payouts/withdrawals.ts`): the first unanswered call sets `unclearAt`; from then on nothing fails automatically: exhaustion or a later refusal *holds* the request (`heldForReview`, still `processing`, funds reserved, never resent) with a `[payouts][alert]`; the operator settles it from the provider dashboard (runbook). Tests: `tests/payout-flow.test.mjs` (two new cases). |
| F3 | Medium | **CSP was `frame-ancestors 'none'` only.** No script, object, base or form restrictions. | Fixed: a per-request nonce CSP from `proxy.ts` (`lib/security/csp.ts`): `script-src 'self' 'nonce-…' 'strict-dynamic'` (no `unsafe-inline`/`unsafe-eval` in production), `object-src 'none'`, `base-uri 'self'`, `frame-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'` + Stripe's hosted pages, `connect-src` limited to us, the R2 S3 endpoint and the R2 public origin, `upgrade-insecure-requests`; plus `Permissions-Policy`, `X-Frame-Options`, `Referrer-Policy`, `nosniff`, HSTS (production). Tests: `tests/security-csp.test.mjs`, `tests/auth-proxy.test.mjs`; E2E `headers.spec.ts` loads the main pages with no CSP violation, and the whole suite runs under the policy. |
| F4 | Medium | **Admin access was a single factor (the mailbox).** Anyone with the admin's email inbox had every admin power. | Fixed (owner requirement, 13.37): admins, ADMIN_EMAILS, support and every enrolled account need a TOTP code after the link; first enrollment needs an operator's single-use bootstrap code; replay, drift, 5-attempt revocation, 12 h verification, recovery codes, SMS recovery with a 24 h cancelable delay, owner copies of every event. Tests: `tests/two-factor.test.mjs`, `tests/support-role.test.mjs`, E2E `accounts.spec.ts`. |
| F5 | Low | The build's bundle check knew Stripe, `whsec_`, Mongo URIs and the Higgsfield header, but not the formats of the keys added later (OpenAI `sk-proj-`, Google `AIza…`, ElevenLabs `sk_<hex>`, Resend `re_…_…`, Xendit `xnd_…`). Values set in the build env were still caught. | Fixed: prefix rules added (`scripts/check-client-bundle.mjs`), with a no-false-positive case. `TWILIO_AUTH_TOKEN` joined `SECRET_KEYS`. |
| F6 | Low | `/api/lookups/[source]` (server key, signed-in) had no per-user limit; it is cached for 10 minutes, so the exposure was the cache-miss rate. | Fixed: 60/min per user (`USER_RATE_LIMITS.lookup`), fail-open on a database error since the list is cached. |
| F7 | Low | The projects store replaced its list wholesale on a second load (React's development double effect, or two loaders), dropping a project created in between; the server had it, the sidebar did not. | Fixed (`lib/studio/projects.ts`): rows with a change in flight keep their optimistic state. E2E `library.spec.ts` creates, renames and deletes a project. |
| F8 | Low (accepted) | Copy sources (Higgsfield outputs) are checked to resolve to public addresses in production, but DNS rebinding between our lookup and `fetch`'s own is possible. Sources come only from Higgsfield's status answers fetched with our key, never from users. | Accepted. Set `COPY_SOURCE_HOSTS` (`lib/generations/config.ts`) to Higgsfield's CDN hosts once a real key shows them; an egress proxy or pinned-address agent is the full fix. |
| F9 | Low (accepted) | `clientIp()` trusts the first `X-Forwarded-For` hop. Correct on Vercel, which sets the header itself; spoofable behind a proxy that forwards client values. | Accepted for Vercel; documented in `docs/deploy.md`. |
| F10 | Info (accepted) | `img-src`/`media-src` allow any https host until `CSP_MEDIA_HOSTS` is set, because Higgsfield's CDN hosts are undocumented and the browser shows them for an output whose copy is pending and for lookup previews. Scripts and connections are never widened. | Accepted; set `CSP_MEDIA_HOSTS` after the first real runs. |
| F11 | Info (accepted) | Inline `style` attributes need `style-src 'unsafe-inline'` (server-rendered React style props). | Accepted (styles cannot execute script). |

GPT Image 2.5's token reserve (13.36) was reviewed as a payment flow: the charge is the reserve computed on the server (never the client's number; `expectedCost` only refuses a higher price), the settle refunds at most the debit, exactly once (unique ledger keys, `settledAt` claim in the same transaction), never charges above the reserve (usage above it is alerted and absorbed), and admin runs stay waived.

## Checklist

**Exposed keys.** Every credential is read only in `server-only` modules through `lib/env.ts`; the only `NEXT_PUBLIC_*` values are the brand name and the (optional, unused) Stripe publishable key. `pnpm build` fails when `.next/static` holds a key prefix, a server-only variable name or any secret value from the build env (F5). Error and log messages name variables, never values; Mongo driver messages are redacted. `.env*` is gitignored except `.env.example`; owner-specific values (ADMIN_EMAILS, recovery phones, the owner email) live only in `.env.local` and the host's env.

**Broken access control.** Every server action (59) and route handler (11):

| Boundary | Auth | Ownership / role | Input |
| - | - | - | - |
| `generation/actions.ts` submit, cancel, refresh | session | `userId` scoping in `submitForUser` / `cancelForUser`; media must be the user's uploads or outputs; project must be the user's | zod (plane, options) + catalog `resolvePlane` |
| `lib/studio/actions.ts` (9: list/delete generations, projects CRUD, uploads list/record) | session (writes) | every query by `userId`; others' ids = "not found" | zod |
| `lib/library/actions.ts` (7) | session | all-or-nothing `userId` filters | zod (≤60 ids) |
| `lib/community/actions.ts` (4) | session (writes) | `publishOwned` / `unpublishOwned` by owner; feed shows `isPublic` only, prompts only when published | zod |
| `lib/billing/actions.ts` (3) | session | the session user's Stripe customer only; amounts never from the client | typed input, plan/pack ids |
| `lib/affiliates/actions.ts` (2) | optional | own code refused; cookie httpOnly | zod |
| `lib/payouts/actions.ts` (4) | session | the user's methods and requests | zod |
| `lib/mature/actions.ts` (2) | session | own switch; eligibility on the server | zod |
| `lib/admin/actions.ts` (8), `lib/affiliates/admin-actions.ts` (7) | 2FA-verified session | `requireAdminWrite` (role admin), except `moderateGeneration` (`requireSupportWrite`: admin or support) | zod |
| `lib/auth/actions.ts` (2), `lib/auth/two-factor-actions.ts` (8) | link / pending session | the pending session behind the cookie; management needs a current code | zod |
| `/api/generations/status` | session | ids not owned → `notFound`; none owned → 404 | UUIDv4, ≤50 |
| `/api/upload` | session | key under `u/{userId}/`; pending row per ticket | type + size allowlist, same-origin |
| `/api/lookups/[source]` | session | allowlisted sources only | — |
| `/api/pricing` | public | rules only (no user data) | — |
| `/api/webhooks/higgsfield` | HMAC URL token + Standard Webhooks signature | status re-fetched, never trusted | envelope |
| `/api/webhooks/stripe` | signature on the raw body | metadata re-checked against `plans.ts` | Stripe types |
| `/api/webhooks/xendit` | callback token (constant time) | status re-read from Xendit | zod |
| `/api/cron/*` | `Bearer CRON_SECRET` (constant time; 404 when unset) | — | — |
| `/media/[...key]` | dev only (404 in production) | HMAC-signed PUTs | key validation |
| Pages `/g/[id]`, `/projects/[id]`, `/assets`, `/account/*`, `/admin/*` | `auth()` per page | 404 for others' ids; admin pages `requireAdminPage` / `requireSupportPage` | — |

Verified end to end by `e2e/access.spec.ts` (user A against user B's generation, project and upload through pages, route handlers and ten server actions) and `e2e/accounts.spec.ts` (pending sessions, support's 404s).

**Client-side trust.** Prices, model paths, settings and credits are recomputed on the server; the client's `expectedCost` can only refuse a higher price. Media inputs must be the user's own; outputs are copied to our storage before completion. Mature content is gated at submit (`requireMatureAllowed`) and at publish. Admin waivers come from the database role of a 2FA-verified session.

**Payment-flow integrity.** Credits move only through `applyLedgerEntry` inside transactions with `$gte` guards (never below zero) and unique `{reason, refType, refId}` keys (idempotent); refunds and settles mirror the debit entries. Stripe events are deduplicated insert-first; a top-up's credits are capped by the pack. Payouts: one open request per affiliate, reserved in a locked transaction, admin approval required, one idempotency key per request, and F2's hold for unclear outcomes. Affiliate codes: self-referral refused at apply, checkout, attribution and commission; promotion codes never stack (`allow_promotion_codes` off with a discount); one referral per customer for life.

**Webhooks.** Higgsfield: token → signature → dedupe on `{requestId, status}` → status re-fetch → finalize; 2xx after the event is saved; duplicate deliveries refund once (E2E `lifecycle.spec.ts`). Stripe: raw body, signature, claim/processing/processed states, retry-safe. Xendit: token, re-read.

**Rate limits.** Magic links 20/IP/h and 5/mailbox/h; submits 10/min; status 60/min; refresh 10/min; uploads 20/min, 200/h; lookups 60/min; publish/report per user; checkout/portal 10/min; payouts 20/min; affiliate apply 20/min; admin writes 120/min; two-factor codes 5/10 min (then the session is revoked); SMS 3/h per account with 5 code attempts.

**Open redirects.** `callbackUrl` and `next` pass `safeCallbackPath` (same-origin paths only, no `//`, backslashes or control characters); magic links are pinned to `AUTH_URL`; `?ref=` only sets a cookie; `?checkout=` resumes our own action.

**SSRF.** Copy sources: https only, redirects followed by hand with every hop checked, private and metadata ranges refused in production, media content types only (F8). Provider adapters inline our own stored inputs; no provider fetches our storage.

**Cookies.** Auth.js session cookies: httpOnly, SameSite=Lax, `__Secure-` and Secure on https. `artifix_ref`: httpOnly, Lax, Secure in production. `artifix_consent`: readable by design (no secret), Lax, Secure on https.

**Logs.** No prompts, emails, tokens, signed URLs or phone numbers in logs: server-function and media/webhook request logging are off; audit lines carry ids; phone numbers are masked (`+63•••••2004`); the dev mail and dev SMS transports write to `.data/` (gitignored), development only.
