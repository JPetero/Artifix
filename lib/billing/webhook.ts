import "server-only"

import { ObjectId, type ClientSession } from "mongodb"

import {
  recordPayment,
  recordRefund,
  transactionFacts,
  cents,
} from "@/lib/affiliates/payments"
import { getCollections, type UserRecord } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { getEnv } from "@/lib/env"
import { isDuplicateKeyError } from "@/lib/studio/server-db"

import {
  applyLedgerEntry,
  resetSubscriptionBucket,
  withLedgerTransaction,
} from "./ledger"
import {
  lookupPriceId,
  verifyPaddleSignature,
  type PriceLookup,
} from "./paddle"
import {
  CREDIT_POLICY,
  PLANS,
  TOPUP_PACKS,
  planAllowance,
  topupCredits,
} from "./plans"
import { sendCreditsAddedReceipt } from "./receipts"

/**
 * POST /api/webhooks/paddle (brief §8, §10; decisions 13.28, 13.39):
 *
 * 1. The raw body and `Paddle-Signature` (`ts=…;h1=…`, HMAC-SHA256 of
 *    `ts:body`) are verified with PADDLE_WEBHOOK_SECRET (bad or missing
 *    signature: 400).
 * 2. Insert-first dedupe on `billing_events._id = event_id`: a processed
 *    event answers 200 at once; one still being processed answers 409 so
 *    Paddle retries later; a failed one is processed again.
 * 3. The event is applied. Every balance change is a ledger entry keyed by a
 *    Paddle id, so even a reprocessed event changes nothing twice:
 *    - transaction.completed for a pack price: top-up credits at the
 *      buyer's plan rate (refId = transaction id), then the "Credits added"
 *      email;
 *    - transaction.completed for a plan price (origin web or api: the first
 *      payment; subscription_recurring: a renewal; subscription_update with
 *      an amount paid: an upgrade): the subscription bucket is reset to the
 *      plan's allowance, and the plan and renewal date set;
 *    - subscription.created / updated / activated / canceled / past_due /
 *      paused / resumed / trialing: the plan follows the subscription; when
 *      it is canceled the account drops to Free and its plan credits go to
 *      0 (a scheduled cancel keeps them until the period ends);
 *    - adjustment.created / updated, once approved, for a refund or a
 *      chargeback: the refunded share of a top-up is clawed back (never
 *      below 0) and the account is flagged for review.
 *    Completed transactions are also stored for the revenue view, with the
 *    affiliate attribution and commission (decision 13.30), and a refund
 *    reverses the matching commission.
 * 4. 200 once applied. Our own transient failures answer 500 so Paddle
 *    retries; events that can never apply (an unknown customer, a price we
 *    do not sell) are recorded, alerted and answered 200.
 */

/** An event that can never be applied: answered 200, alerted. */
class PermanentWebhookError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PermanentWebhookError"
  }
}

const STALE_CLAIM_MS = 2 * 60_000

export type PaddleWebhookDeps = {
  /** Runs work after the response (Next's `after`); default: now, unawaited. */
  defer?: (task: () => Promise<unknown>) => void
  now?: () => Date
}

type Deps = Required<PaddleWebhookDeps>

function json(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status })
}

function alert(message: string, context: Record<string, unknown>) {
  console.error(`[billing][alert] ${message}`, context)
}

// Payload readers ----------------------------------------------------------------

type Loose = Record<string, unknown>

function asRecord(value: unknown): Loose {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Loose)
    : {}
}

function str(value: unknown, prefix = ""): string | undefined {
  return typeof value === "string" && value.startsWith(prefix) && value
    ? value
    : undefined
}

function dateOf(value: unknown): Date | undefined {
  if (typeof value !== "string" || !value) return undefined
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? undefined : date
}

/** Our `custom_data`: string values only. */
function customDataOf(value: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, item] of Object.entries(asRecord(value)))
    if (typeof item === "string") out[key] = item
  return out
}

function validUserId(value: unknown): string | undefined {
  return typeof value === "string" && /^[0-9a-f]{24}$/i.test(value)
    ? value.toLowerCase()
    : undefined
}

/** The first line item whose price we sell, with its quantity. */
function soldItem(
  items: unknown
): { priceId: string; quantity: number; found: PriceLookup } | null {
  for (const raw of Array.isArray(items) ? items : []) {
    const item = asRecord(raw)
    const priceId =
      str(asRecord(item.price).id, "pri_") ?? str(item.price_id, "pri_")
    const found = lookupPriceId(priceId)
    if (found && priceId) {
      const quantity = typeof item.quantity === "number" ? item.quantity : 1
      return { priceId, quantity, found }
    }
  }
  return null
}

/** The account a Paddle object belongs to: by customer id, else by our custom_data. */
async function findUser(
  customerId: string | undefined,
  customUserId: string | undefined,
  session?: ClientSession
): Promise<UserRecord | null> {
  const { users } = await getCollections()
  if (customerId) {
    const user = await users.findOne(
      { paddleCustomerId: customerId },
      { session }
    )
    if (user) return user
  }
  const userId = validUserId(customUserId)
  if (userId) return users.findOne({ _id: new ObjectId(userId) }, { session })
  return null
}

/** Stores the Paddle customer on the account the first time we see it. */
async function linkCustomer(
  user: UserRecord,
  customerId: string | undefined,
  session?: ClientSession
): Promise<void> {
  if (!customerId || user.paddleCustomerId) return
  const { users } = await getCollections()
  try {
    await users.updateOne(
      { _id: user._id, paddleCustomerId: { $exists: false } },
      { $set: { paddleCustomerId: customerId } },
      { session }
    )
  } catch (caught) {
    if (!isDuplicateKeyError(caught)) throw caught
    alert("Paddle customer already linked to another account", {
      userId: user._id.toHexString(),
    })
  }
}

// transaction.completed: top-ups ------------------------------------------------

async function grantTopup(
  txn: Loose,
  item: { quantity: number; found: Extract<PriceLookup, { kind: "pack" }> },
  deps: Deps,
  eventAt: Date
): Promise<void> {
  const id = str(txn.id, "txn_")
  if (!id) throw new PermanentWebhookError("transaction without an id")
  const custom = customDataOf(txn.custom_data)
  const customerId = str(txn.customer_id, "ctm_")
  const pack = item.found.pack
  const quantity = item.quantity
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100)
    throw new PermanentWebhookError("top-up quantity out of range")
  const user = await findUser(customerId, custom.userId)
  const customUser = validUserId(custom.userId)
  if (!user || (customUser && user._id.toHexString() !== customUser))
    throw new PermanentWebhookError("top-up for an unknown account")
  const userId = user._id.toHexString()
  await linkCustomer(user, customerId)
  const totals = asRecord(asRecord(txn.details).totals)
  const expectedCents = Math.round(TOPUP_PACKS[pack].priceUsd * 100) * quantity
  if (cents(totals.subtotal) !== expectedCents)
    alert("top-up price differs from plans.ts", {
      transactionId: id,
      subtotal: cents(totals.subtotal),
      expectedCents,
    })

  const { creditLedger } = await getCollections()
  const granted = await creditLedger.findOne({
    reason: "topup_purchase",
    refType: "paddle_transaction",
    refId: id,
  })
  if (!granted) {
    // The buyer's plan when it is paid sets the rate (our checkout showed the same).
    const credits = topupCredits(pack, user.plan) * quantity
    const result = await applyLedgerEntry({
      userId,
      delta: credits,
      bucket: "topup",
      reason: "topup_purchase",
      refType: "paddle_transaction",
      refId: id,
      note: TOPUP_PACKS[pack].name,
      paymentId: id,
    })
    if (result.created)
      deps.defer(() =>
        sendCreditsAddedReceipt({
          userId,
          packName: TOPUP_PACKS[pack].name,
          credits,
        })
      )
  }
  const facts = transactionFacts(totals, txn.currency_code)
  await recordPayment(
    {
      source: "paddle_transaction",
      sourceId: id,
      userId,
      kind: "topup",
      ...facts,
      paidAt: dateOf(txn.billed_at) ?? eventAt,
      ...(custom.affiliateCode ? { metadataCode: custom.affiliateCode } : {}),
    },
    deps.now()
  )
}

// transaction.completed: subscription payments ------------------------------------

/** Origins whose payment starts a plan period: the checkout and each renewal. */
const PERIOD_ORIGINS = new Set(["web", "api", "subscription_recurring"])

async function applySubscriptionPayment(
  txn: Loose,
  item: { priceId: string; found: Extract<PriceLookup, { kind: "plan" }> },
  deps: Deps,
  eventAt: Date
): Promise<void> {
  const id = str(txn.id, "txn_")
  if (!id) throw new PermanentWebhookError("transaction without an id")
  const origin = typeof txn.origin === "string" ? txn.origin : ""
  const totals = asRecord(asRecord(txn.details).totals)
  const facts = transactionFacts(totals, txn.currency_code)
  const paidUpdate = origin === "subscription_update" && facts.paidCents > 0
  const custom = customDataOf(txn.custom_data)
  const customerId = str(txn.customer_id, "ctm_")
  const subscriptionId = str(txn.subscription_id, "sub_")
  const { plan, interval } = item.found
  const periodEnd = dateOf(asRecord(txn.billing_period).ends_at)

  if (PERIOD_ORIGINS.has(origin) || paidUpdate) {
    const allowance = planAllowance(plan, interval)
    await withLedgerTransaction(async (session) => {
      const user = await findUser(customerId, custom.userId, session)
      if (!user)
        throw new PermanentWebhookError("payment for an unknown account")
      const userId = user._id.toHexString()
      await linkCustomer(user, customerId, session)
      const note = `${PLANS[plan].name} plan (${interval})`
      if (CREDIT_POLICY.resetSubscriptionOnInvoice) {
        await resetSubscriptionBucket(
          {
            userId,
            target: allowance,
            reason: "subscription_reset",
            refType: "paddle_transaction",
            refId: id,
            note,
          },
          { session }
        )
      } else {
        await applyLedgerEntry(
          {
            userId,
            delta: allowance,
            bucket: "subscription",
            reason: "subscription_grant",
            refType: "paddle_transaction",
            refId: id,
            note,
          },
          { session }
        )
      }
      const { users } = await getCollections()
      const set: Record<string, unknown> = {
        plan,
        ...(periodEnd ? { planRenewsAt: periodEnd } : {}),
      }
      const current = user.subscription
      if (
        subscriptionId &&
        (!current ||
          current.id !== subscriptionId ||
          current.eventAt.getTime() <= eventAt.getTime())
      )
        set.subscription = {
          id: subscriptionId,
          status: "active",
          plan,
          interval,
          priceId: item.priceId,
          cancelAtPeriodEnd:
            current?.id === subscriptionId ? current.cancelAtPeriodEnd : false,
          ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
          eventAt,
        }
      await users.updateOne({ _id: user._id }, { $set: set }, { session })
    })
  }

  if (facts.paidCents <= 0) return
  const user = await findUser(customerId, custom.userId)
  if (!user) {
    if (PERIOD_ORIGINS.has(origin) || paidUpdate) return
    throw new PermanentWebhookError("payment for an unknown account")
  }
  await recordPayment(
    {
      source: "paddle_transaction",
      sourceId: id,
      userId: user._id.toHexString(),
      kind: "subscription",
      ...facts,
      paidAt: dateOf(txn.billed_at) ?? eventAt,
      ...(custom.affiliateCode ? { metadataCode: custom.affiliateCode } : {}),
    },
    deps.now()
  )
}

async function applyTransaction(
  txn: Loose,
  deps: Deps,
  eventAt: Date
): Promise<void> {
  if (txn.status !== "completed") return
  // A card update charges nothing and sells nothing.
  if (txn.origin === "subscription_payment_method_change") return
  const item = soldItem(txn.items)
  if (!item)
    throw new PermanentWebhookError("transaction for a price we do not sell")
  if (item.found.kind === "pack")
    return grantTopup(
      txn,
      { quantity: item.quantity, found: item.found },
      deps,
      eventAt
    )
  return applySubscriptionPayment(
    txn,
    { priceId: item.priceId, found: item.found },
    deps,
    eventAt
  )
}

// subscription.* ------------------------------------------------------------------

const PLAN_STATUSES = new Set(["active", "trialing", "past_due"])

async function syncSubscription(sub: Loose, eventAt: Date): Promise<void> {
  const id = str(sub.id, "sub_")
  if (!id) throw new PermanentWebhookError("subscription without an id")
  const status = typeof sub.status === "string" ? sub.status : "unknown"
  const item = soldItem(sub.items)
  const custom = customDataOf(sub.custom_data)
  const customerId = str(sub.customer_id, "ctm_")
  const periodEnd = dateOf(asRecord(sub.current_billing_period).ends_at)
  const cancelAtPeriodEnd =
    asRecord(sub.scheduled_change).action === "cancel" && status !== "canceled"
  await withLedgerTransaction(async (session) => {
    const user = await findUser(customerId, custom.userId, session)
    if (!user)
      throw new PermanentWebhookError("subscription for an unknown account")
    await linkCustomer(user, customerId, session)
    const current = user.subscription
    // An older event, or one about a subscription the account replaced.
    if (current && current.id === id && current.eventAt > eventAt) return
    const replaced =
      current !== undefined &&
      current.id !== id &&
      PLAN_STATUSES.has(current.status)
    if (replaced && !PLAN_STATUSES.has(status)) return
    const { users } = await getCollections()
    if (status === "canceled") {
      await users.updateOne(
        { _id: user._id },
        {
          $set: {
            plan: "free",
            ...(current
              ? {
                  subscription: {
                    ...current,
                    id,
                    status: "canceled",
                    cancelAtPeriodEnd: false,
                    eventAt,
                  },
                }
              : {}),
          },
          $unset: { planRenewsAt: "" },
        },
        { session }
      )
      if (CREDIT_POLICY.clearSubscriptionOnEnd)
        await resetSubscriptionBucket(
          {
            userId: user._id.toHexString(),
            target: 0,
            reason: "subscription_reset",
            refType: "paddle_subscription",
            refId: id,
            note: "Plan ended",
          },
          { session }
        )
      return
    }
    if (item?.found.kind !== "plan") {
      alert("subscription for a price we do not sell", { subscriptionId: id })
      return
    }
    const record = {
      id,
      status,
      plan: item.found.plan,
      interval: item.found.interval,
      priceId: item.priceId,
      cancelAtPeriodEnd,
      ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
      eventAt,
    }
    const set: Record<string, unknown> = { subscription: record }
    if (PLAN_STATUSES.has(status)) {
      set.plan = item.found.plan
      if (periodEnd) set.planRenewsAt = periodEnd
    }
    await users.updateOne({ _id: user._id }, { $set: set }, { session })
  })
}

// adjustment.* (refunds and chargebacks) -------------------------------------------

/** Adjustments that return money to the customer. */
const MONEY_BACK = new Set(["refund", "chargeback", "chargeback_warning"])

async function applyAdjustment(adj: Loose, now: Date): Promise<void> {
  // Live refunds wait for Paddle's approval (adjustment.updated → approved).
  if (adj.status !== "approved") return
  const action = typeof adj.action === "string" ? adj.action : ""
  if (!MONEY_BACK.has(action)) return
  const id = str(adj.id, "adj_")
  const transactionId = str(adj.transaction_id, "txn_")
  const amount = cents(asRecord(adj.totals).total)
  if (!id || !transactionId || amount <= 0) return
  const customerId = str(adj.customer_id, "ctm_")

  await withLedgerTransaction(async (session) => {
    const { billingPayments, creditLedger, users } = await getCollections()
    const purchase = await creditLedger.findOne(
      {
        reason: "topup_purchase",
        refType: "paddle_transaction",
        refId: transactionId,
      },
      { session }
    )
    let shortfall = 0
    let userObjectId: ObjectId | undefined
    if (purchase) {
      userObjectId = new ObjectId(purchase.userId)
      const done = await creditLedger.findOne(
        { reason: "payment_refund", refType: "paddle_adjustment", refId: id },
        { session }
      )
      if (done) return
      const payment = await billingPayments.findOne(
        { source: "paddle_transaction", sourceId: transactionId },
        { session }
      )
      const paid = payment?.paidCents ?? 0
      const ratio =
        paid > 0 ? Math.min(1, amount / paid) : adj.type === "full" ? 1 : 0
      const earlier = await creditLedger
        .find(
          { reason: "payment_refund", paymentId: transactionId },
          { session }
        )
        .toArray()
      const already = earlier.reduce((sum, entry) => sum - entry.delta, 0)
      const want = Math.max(
        0,
        Math.min(Math.round(purchase.delta * ratio), purchase.delta - already)
      )
      const user = await users.findOne(
        { _id: userObjectId },
        { session, projection: { credits: 1 } }
      )
      const take = Math.min(want, Math.max(0, user?.credits?.topup ?? 0))
      shortfall = want - take
      if (take > 0)
        await applyLedgerEntry(
          {
            userId: purchase.userId,
            delta: -take,
            bucket: "topup",
            reason: "payment_refund",
            refType: "paddle_adjustment",
            refId: id,
            note:
              shortfall > 0
                ? `${action === "refund" ? "Refund" : "Chargeback"}; ${shortfall} credits already spent`
                : action === "refund"
                  ? "Refund"
                  : "Chargeback",
            paymentId: transactionId,
          },
          { session }
        )
    } else {
      // A subscription payment (or one we did not sell): flag only.
      const user = await findUser(customerId, undefined, session)
      userObjectId = user?._id
    }
    if (!userObjectId) {
      alert("refund for an unknown account", { adjustmentId: id })
      return
    }
    await users.updateOne(
      { _id: userObjectId },
      {
        $set: {
          billingReview: {
            reason: `${purchase ? "topup" : "payment"}_${action === "refund" ? "refunded" : "charged_back"}`,
            shortfall,
            flaggedAt: now,
            ref: id,
          },
        },
      },
      { session }
    )
    if (shortfall > 0)
      alert("refund clawback short: credits already spent", {
        adjustmentId: id,
        shortfall,
      })
  })
  await recordRefund(
    { adjustmentId: id, transactionId, amountCents: amount },
    now
  )
}

// The route ------------------------------------------------------------------------

type PaddleEvent = {
  event_id: string
  event_type: string
  occurred_at?: string
  data: Loose
}

const SUBSCRIPTION_EVENTS = new Set([
  "subscription.created",
  "subscription.updated",
  "subscription.activated",
  "subscription.canceled",
  "subscription.past_due",
  "subscription.paused",
  "subscription.resumed",
  "subscription.trialing",
])

async function applyEvent(event: PaddleEvent, deps: Deps): Promise<void> {
  const eventAt = dateOf(event.occurred_at) ?? deps.now()
  if (event.event_type === "transaction.completed")
    return applyTransaction(event.data, deps, eventAt)
  if (SUBSCRIPTION_EVENTS.has(event.event_type))
    return syncSubscription(event.data, eventAt)
  if (
    event.event_type === "adjustment.created" ||
    event.event_type === "adjustment.updated"
  )
    return applyAdjustment(event.data, deps.now())
}

function parseEvent(raw: string): PaddleEvent | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  const event = asRecord(parsed)
  const id = str(event.event_id, "evt_")
  const type = typeof event.event_type === "string" ? event.event_type : ""
  if (!id || !type) return null
  return {
    event_id: id,
    event_type: type,
    ...(typeof event.occurred_at === "string"
      ? { occurred_at: event.occurred_at }
      : {}),
    data: asRecord(event.data),
  }
}

type Claim = "claimed" | "duplicate" | "busy"

async function claimEvent(event: PaddleEvent, now: Date): Promise<Claim> {
  const { billingEvents } = await getCollections()
  try {
    await billingEvents.insertOne({
      _id: event.event_id,
      provider: "paddle",
      type: event.event_type,
      status: "processing",
      processedAt: now,
      receivedAt: now,
      attempts: 1,
    })
    return "claimed"
  } catch (caught) {
    if ((caught as { code?: unknown }).code !== 11000) throw caught
  }
  const existing = await billingEvents.findOne({ _id: event.event_id })
  if (
    !existing ||
    existing.status === undefined ||
    existing.status === "processed"
  )
    return "duplicate"
  const stale = now.getTime() - existing.processedAt.getTime() > STALE_CLAIM_MS
  if (existing.status === "processing" && !stale) return "busy"
  const reclaimed = await billingEvents.updateOne(
    {
      _id: event.event_id,
      status: existing.status,
      processedAt: existing.processedAt,
    },
    { $set: { status: "processing", processedAt: now }, $inc: { attempts: 1 } }
  )
  return reclaimed.modifiedCount === 1 ? "claimed" : "busy"
}

export async function handlePaddleWebhook(
  request: Request,
  options: PaddleWebhookDeps = {}
): Promise<Response> {
  const deps: Deps = {
    defer:
      options.defer ??
      ((task) => {
        void task().catch(() => undefined)
      }),
    now: options.now ?? (() => new Date()),
  }
  const secret = getEnv().PADDLE_WEBHOOK_SECRET
  if (!secret) {
    console.error("[billing] PADDLE_WEBHOOK_SECRET is not set")
    return json(503, { error: "Billing isn't configured." })
  }
  const signature = request.headers.get("paddle-signature")
  if (!signature) return json(400, { error: "Missing signature." })
  const raw = await request.text()
  if (
    !verifyPaddleSignature(
      raw,
      signature,
      secret,
      Math.floor(deps.now().getTime() / 1000)
    )
  )
    return json(400, { error: "Invalid signature." })
  const event = parseEvent(raw)
  if (!event) return json(400, { error: "Invalid event." })
  if (!isDatabaseConfigured()) {
    console.error("[billing] MongoDB is not configured")
    return json(503, { error: "Billing isn't configured." })
  }

  let claim: Claim
  try {
    claim = await claimEvent(event, deps.now())
  } catch (caught) {
    console.error("[billing] could not record the Paddle event", {
      eventId: event.event_id,
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return json(500, { error: "Try again." })
  }
  if (claim === "duplicate")
    return json(200, { received: true, duplicate: true })
  if (claim === "busy") return json(409, { error: "Event is being processed." })

  const { billingEvents } = await getCollections()
  try {
    await applyEvent(event, deps)
    await billingEvents.updateOne(
      { _id: event.event_id },
      {
        $set: { status: "processed", processedAt: deps.now() },
        $unset: { error: "" },
      }
    )
    return json(200, { received: true })
  } catch (caught) {
    const name = caught instanceof Error ? caught.name : typeof caught
    if (caught instanceof PermanentWebhookError) {
      alert(`Paddle event not applied: ${caught.message}`, {
        eventId: event.event_id,
        type: event.event_type,
      })
      await billingEvents
        .updateOne(
          { _id: event.event_id },
          {
            $set: {
              status: "processed",
              processedAt: deps.now(),
              error: caught.message,
            },
          }
        )
        .catch(() => undefined)
      return json(200, { received: true, applied: false })
    }
    console.error("[billing] Paddle event failed; Paddle will retry", {
      eventId: event.event_id,
      type: event.event_type,
      name,
    })
    await billingEvents
      .updateOne(
        { _id: event.event_id },
        { $set: { status: "failed", processedAt: deps.now(), error: name } }
      )
      .catch(() => undefined)
    return json(500, { error: "Try again." })
  }
}
