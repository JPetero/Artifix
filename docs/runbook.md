# Runbook

Short answers for the incidents we expect. Logs: Vercel → Project → Logs (filter by the tags below). Every operator alert is an error line tagged `[…][alert]`; set up a Vercel log drain or a saved search on `][alert]` that pages the owner.

| Tag | Source |
| - | - |
| `[higgsfield][alert]` | Higgsfield API errors (status, code, correlation id) |
| `[generation][alert]` | lifecycle: lost runs, copies given up, late accepts, provider output problems |
| `[billing][alert]` | Paddle events not applied, price mismatches, refund clawbacks short, key/environment mismatch, token usage above a reserve, settle failures |
| `[payouts][alert]` | payouts held for review |
| `[auth][audit]` | two-factor events (also emailed to `OWNER_RECOVERY_EMAIL`) |
| `[reconcile]` | reconciler tick summaries and failures |

Queries below use `mongosh "$MONGODB_URI"` on the production database (`use artifix-studio`).

## Higgsfield

- **Down / 5xx / timeouts:** submits retry (1/2/4 s) then answer the user that it was sent but is being checked; runs stay `pending_submit` and the reconciler resubmits with the same Idempotency-Key. Nothing to do but watch `[higgsfield][alert]`; check status.higgsfield.ai. Runs not confirmable within 15 minutes are failed and refunded automatically.
- **401 / 403 (bad or revoked key):** users see "unavailable". Rotate `HF_CREDENTIALS` in Vercel and redeploy (below). A wrong account's key answers 404 for our requests: five 404s in a tick raise an alert.
- **Insufficient balance:** top up the Higgsfield account. Submits are refused meanwhile (users are not charged).
- **429 `account_queue_full`:** we wait for `Retry-After` inside the submit budget; persistent 429s mean `HF_MAX_CONCURRENCY` is above the account's real limit: lower it.

## A stuck run

```js
db.generations.find({ status: { $in: ["pending_submit", "queued", "in_progress"] }, createdAt: { $lt: new Date(Date.now() - 20*60e3) } }, { _id: 1, modelId: 1, status: 1, hfRequestId: 1, lookFailures: 1 })
```

Trigger a tick by hand: `curl -H "Authorization: Bearer $CRON_SECRET" https://artifix.ai/api/cron/reconcile`. Runs in progress at Higgsfield are watched up to 45 minutes, then failed and refunded with an alert. Never edit `status` by hand: a failed run must go through the refund path (`refundGeneration`, idempotent).

## Webhook failures

- **Higgsfield:** deliveries failing signature (400) after a secret change: set the new `HF_WEBHOOK_SIGNING_SECRET` and redeploy (deliveries refused meanwhile are covered by the reconciler). 404s mean the URL token does not match `HF_WEBHOOK_SECRET`.
- **Paddle:** the notification destination's logs in the Paddle dashboard show failed deliveries (live retries up to 60 times over about 2 days, sandbox 3 times in about 2 minutes); fix the cause, then replay the notification. Events are deduplicated on `event_id`, so replaying is safe. `billing_events` with `status: "failed"` are retried; `error` names the cause. 400 on every delivery means `PADDLE_WEBHOOK_SECRET` is not this destination's secret key (or the server clock is off by more than 5 minutes).

## Billing incidents (Paddle)

- **"Billing isn't configured" for everyone:** `PADDLE_API_KEY` or `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN` is unset, or the key's environment does not match `PADDLE_ENV` (`[billing][alert] PADDLE_API_KEY does not match PADDLE_ENV`).
- **"This plan isn't available yet":** `[billing][alert] Paddle price does not match plans.ts`. Fix the price in Paddle (or the id in `PADDLE_PRICE_*`); the check is cached 10 minutes per instance.
- **Paid but no credits:** find the transaction (`txn_…`) in Paddle, then `db.billing_events.find({ type: "transaction.completed" }).sort({ receivedAt: -1 }).limit(20)`. `error: "top-up for an unknown account"` means custom_data had no valid user and the Paddle customer is not linked: grant by hand with `pnpm db:grant-credits` (note the transaction id) and link `paddleCustomerId` on the user.
- **Refunds and chargebacks:** live refunds wait for Paddle's approval; nothing changes until `adjustment.updated` arrives with `approved`. Approved refunds and chargebacks claw back the refunded share of a pack (never below 0) and set `billingReview` on the user (/admin/users?flagged=1). `refund clawback short` means the credits were already spent: decide case by case (the admin page shows the shortfall).
- **Plan change refused:** the customer's payment failed (`on_payment_failure: prevent_change`), so the old plan stays; they update the card in the portal and try again. A `past_due` subscription can't be changed until it is paid.
- **Paddle account under review or paused:** checkout answers with an error; nothing to fix in the app. Keep `MATURE_CONTENT_ENABLED` unset (decision 13.39).

## Payout failures

- `failed` returns the funds automatically; the affiliate can request again.
- **Held for review** (`heldForReview: true`, still `processing`): a provider call went unanswered, so the money may have left. Check the provider's dashboard for the request id (the idempotency key is `payout-<id>`), then settle by hand:

```js
// Paid at the provider:
db.payout_requests.updateOne({ _id: ObjectId("<id>") }, { $set: { status: "paid", paidAt: new Date(), updatedAt: new Date() }, $unset: { heldForReview: "" } })
// Not paid (the funds return to the affiliate):
db.payout_requests.updateOne({ _id: ObjectId("<id>") }, { $set: { status: "failed", failedAt: new Date(), failureReason: "Not sent (checked by hand)", updatedAt: new Date() }, $unset: { heldForReview: "" } })
```

## Key rotation

1. Create the new key at the provider; set it in Vercel (Production, then Preview); redeploy; revoke the old key.
2. `HF_WEBHOOK_SIGNING_SECRET` (Higgsfield's): reveal or roll it in the Higgsfield console, set it, redeploy; unsigned or old-signature deliveries are refused meanwhile and the reconciler finishes those runs.
3. `HF_WEBHOOK_SECRET` (our URL token): changing it invalidates the URLs of runs already in flight; they finish through the reconciler.
4. `PADDLE_WEBHOOK_SECRET`: rotate the notification destination's secret key in Paddle, set it, redeploy (the check accepts any matching `h1`, so an overlap while Paddle sends both signatures is fine). `PADDLE_API_KEY`: create the new key, set it, redeploy, revoke the old one.
5. `AUTH_SECRET`: signs everyone out on next request and, unless `PAYOUT_SEAL_SECRET` is set, makes sealed TOTP secrets and payout details unreadable (admins re-enroll, affiliates re-link). Prefer setting `PAYOUT_SEAL_SECRET` first.
6. `CRON_SECRET`: set it in Vercel; crons pick it up on the next deploy.

## Restoring credits

`pnpm db:grant-credits --email <a> --credits <n> --note "<reason>"` (negative removes, never below 0), or /admin/users/<id> → Adjust credits. Both write an `admin_adjust` ledger entry; never `$inc` balances by hand.

## Moderation reports

/admin/moderation lists open reports: Unpublish removes a generation from Community, Dismiss closes the report. Support accounts can do both. Prompts are shown only for published items.

## Admin and support lockout

Admins, ADMIN_EMAILS, support (SUPPORT_EMAILS) and every enrolled account sign in with a magic link **and** an authenticator code (decision 13.37). The owner gets a copy of every event at `OWNER_RECOVERY_EMAIL`.

- **First enrollment / a new admin:** the person signs in once (lands on the setup page), then an operator runs `pnpm admin:2fa-bootstrap <email>` (production env) and hands over the code by a channel other than that email; it works once, for 30 minutes.
- **Lost phone, has recovery codes:** enter one at /login/2fa instead of a code; then /admin/security → New recovery codes.
- **Lost phone, no recovery codes, SMS set up:** /login/2fa → "Lost your authenticator?" → pick a recovery number → enter the SMS code. The reset takes effect 24 hours later; the account's email, the owner and both phones get a cancel link. After 24 hours the next sign-in enrolls a new authenticator (no bootstrap code). SMS never signs anyone in.
- **Break-glass:** `pnpm admin:reset-2fa <email>` clears the authenticator and recovery codes and signs out every session; then issue a bootstrap code.
- **Five wrong codes** revoke that session (a new link is needed); repeated revocations for an account you don't recognise: remove it from ADMIN_EMAILS / SUPPORT_EMAILS and reset its two-factor.

## Backups (Atlas)

Continuous backups with point-in-time restore on the production cluster; restore to a **new** cluster, point a preview at it to check, then switch `MONGODB_URI`. R2 objects are not versioned by default: enable bucket lifecycle/versioning if you need undelete.

## Showcase media

`pnpm media:showcase --dry-run` lists the shots and the estimated API cost; `pnpm media:showcase --max-usd <n>` makes them with the production env (admin runs: free in credits, billed by Higgsfield). Idempotent; `--force` redoes, `--only <prefix>` limits.
