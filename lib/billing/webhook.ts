import "server-only"

import { ObjectId, type ClientSession } from "mongodb"
import type Stripe from "stripe"

import {
  invoiceFacts,
  recordPayment,
  recordRefund,
  sessionFacts,
} from "@/lib/affiliates/payments"
import { getCollections, type UserRecord } from "@/lib/db/collections"
import { isDatabaseConfigured } from "@/lib/db/mongo"
import { getEnv } from "@/lib/env"

import {
  applyLedgerEntry,
  resetSubscriptionBucket,
  withLedgerTransaction,
} from "./ledger"
import {
  CREDIT_POLICY,
  PLANS,
  TOPUP_PACKS,
  isTopupPackId,
  planAllowance,
  topupCredits,
  type BillingInterval,
  type PaidPlanId,
} from "./plans"
import { sendCreditsAddedReceipt } from "./receipts"
import { lookupPriceId, stripeWebhooks } from "./stripe"

/**
 * POST /api/webhooks/stripe (brief §8, §10; decision 13.28):
 *
 * 1. The raw body and `Stripe-Signature` are verified with
 *    STRIPE_WEBHOOK_SECRET (bad or missing signature: 400).
 * 2. Insert-first dedupe on `stripe_events._id = event.id`: a processed
 *    event answers 200 at once; one still being processed answers 409 so
 *    Stripe retries later; a failed one is processed again.
 * 3. The event is applied. Every balance change is a ledger entry keyed by a
 *    Stripe id, so even a reprocessed event changes nothing twice:
 *    - checkout.session.completed / async_payment_succeeded (payment):
 *      top-up credits (refId = session id), then the "Credits added" email;
 *    - invoice.paid (subscription_create, subscription_cycle, and a paid
 *      subscription_update): the subscription bucket is reset to the plan's
 *      allowance (refId = invoice id), and the plan and renewal date set;
 *    - customer.subscription.created / updated / deleted: the plan follows
 *      the subscription; when it ends the account drops to Free and its
 *      plan credits go to 0 (they last until the period ends);
 *    - charge.refunded: the refunded share of a top-up is clawed back (never
 *      below 0) and the account is flagged for review.
 *    Paid invoices and top-ups are also stored for the revenue view, with
 *    the affiliate attribution and commission (decision 13.30), and a
 *    refund reverses the matching commission.
 * 4. 200 once applied. Our own transient failures answer 500 so Stripe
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

export type StripeWebhookDeps = {
  /** Runs work after the response (Next's `after`); default: now, unawaited. */
  defer?: (task: () => Promise<unknown>) => void
  now?: () => Date
}

function json(status: number, body: Record<string, unknown>): Response {
  return Response.json(body, { status })
}

function alert(message: string, context: Record<string, unknown>) {
  console.error(`[billing][alert] ${message}`, context)
}

// Payload readers. Webhook endpoints can be pinned to older API versions,
// so the moved fields are read from both places.

type Loose = Record<string, unknown>

function asRecord(value: unknown): Loose {
  return value && typeof value === "object" ? (value as Loose) : {}
}

function idOf(value: unknown): string | undefined {
  if (typeof value === "string" && value) return value
  const id = asRecord(value).id
  return typeof id === "string" && id ? id : undefined
}

function dateOf(seconds: unknown): Date | undefined {
  return typeof seconds === "number" && seconds > 0
    ? new Date(seconds * 1000)
    : undefined
}

function metadataOf(value: unknown): Record<string, string> {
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

/** The account a Stripe object belongs to: by customer id, else by our metadata. */
async function findUser(
  customer: string | undefined,
  metadataUserId: string | undefined,
  session?: ClientSession
): Promise<UserRecord | null> {
  const { users } = await getCollections()
  if (customer) {
    const user = await users.findOne(
      { stripeCustomerId: customer },
      { session }
    )
    if (user) return user
  }
  const userId = validUserId(metadataUserId)
  if (userId) return users.findOne({ _id: new ObjectId(userId) }, { session })
  return null
}

// checkout.session.* -----------------------------------------------------------

async function grantTopup(
  session: Stripe.Checkout.Session,
  deps: Required<StripeWebhookDeps>
): Promise<void> {
  if (session.mode !== "payment") return
  if (session.payment_status !== "paid") return
  const metadata = metadataOf(session.metadata)
  if (metadata.kind !== "topup") return
  const userId = validUserId(metadata.userId ?? session.client_reference_id)
  const pack = metadata.pack
  const credits = Number(metadata.credits)
  if (!userId || !isTopupPackId(pack))
    throw new PermanentWebhookError("top-up session without our metadata")
  // Our server set these when it created the session; still, a pack never
  // grants more than its best rate.
  const max = topupCredits(pack, "ultra")
  if (!Number.isSafeInteger(credits) || credits <= 0 || credits > max)
    throw new PermanentWebhookError("top-up credits out of range")
  const expectedCents = Math.round(TOPUP_PACKS[pack].priceUsd * 100)
  if (session.amount_total !== null && session.amount_total !== expectedCents)
    alert("top-up paid amount differs from plans.ts", {
      sessionId: session.id,
      amountTotal: session.amount_total,
      expectedCents,
    })
  const user = await findUser(idOf(session.customer), userId)
  if (!user || user._id.toHexString() !== userId)
    throw new PermanentWebhookError("top-up for an unknown account")
  const paymentIntent = idOf(session.payment_intent)
  const result = await applyLedgerEntry({
    userId,
    delta: credits,
    bucket: "topup",
    reason: "topup_purchase",
    refType: "stripe_checkout_session",
    refId: session.id,
    note: TOPUP_PACKS[pack].name,
    ...(paymentIntent ? { stripePaymentIntentId: paymentIntent } : {}),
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

// invoice.paid ------------------------------------------------------------------

const RESET_REASONS = new Set(["subscription_create", "subscription_cycle"])

type InvoicePlan = {
  plan: PaidPlanId
  interval: BillingInterval
  priceId: string
  periodEnd?: Date
}

function invoicePlan(invoice: Stripe.Invoice): InvoicePlan | null {
  const lines = asRecord(invoice.lines).data
  for (const raw of Array.isArray(lines) ? lines : []) {
    const line = asRecord(raw)
    const pricing = asRecord(asRecord(line.pricing).price_details)
    const priceId = idOf(pricing.price) ?? idOf(line.price)
    const found = lookupPriceId(priceId)
    if (found?.kind === "plan" && priceId)
      return {
        plan: found.plan,
        interval: found.interval,
        priceId,
        periodEnd: dateOf(asRecord(line.period).end),
      }
  }
  return null
}

function invoiceSubscription(invoice: Stripe.Invoice): {
  id?: string
  metadata: Record<string, string>
} {
  const details = asRecord(asRecord(invoice.parent).subscription_details)
  const legacy = asRecord(invoice as unknown).subscription
  return {
    id: idOf(details.subscription) ?? idOf(legacy),
    metadata: metadataOf(details.metadata),
  }
}

async function applyInvoicePaid(
  invoice: Stripe.Invoice,
  eventAt: Date
): Promise<void> {
  const reason = invoice.billing_reason ?? ""
  const paidUpdate =
    reason === "subscription_update" && (invoice.amount_paid ?? 0) > 0
  if (!RESET_REASONS.has(reason) && !paidUpdate) return
  const found = invoicePlan(invoice)
  if (!found)
    throw new PermanentWebhookError("paid invoice for a price we do not sell")
  const subscription = invoiceSubscription(invoice)
  if (!invoice.id) throw new PermanentWebhookError("invoice without an id")
  const invoiceId = invoice.id
  const allowance = planAllowance(found.plan, found.interval)
  await withLedgerTransaction(async (session) => {
    const user = await findUser(
      idOf(invoice.customer),
      subscription.metadata.userId,
      session
    )
    if (!user) throw new PermanentWebhookError("invoice for an unknown account")
    const userId = user._id.toHexString()
    const note = `${PLANS[found.plan].name} plan (${found.interval})`
    if (CREDIT_POLICY.resetSubscriptionOnInvoice) {
      await resetSubscriptionBucket(
        {
          userId,
          target: allowance,
          reason: "subscription_reset",
          refType: "stripe_invoice",
          refId: invoiceId,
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
          refType: "stripe_invoice",
          refId: invoiceId,
          note,
        },
        { session }
      )
    }
    const { users } = await getCollections()
    const set: Record<string, unknown> = {
      plan: found.plan,
      ...(found.periodEnd ? { planRenewsAt: found.periodEnd } : {}),
    }
    const current = user.subscription
    if (
      subscription.id &&
      (!current ||
        current.id !== subscription.id ||
        current.eventAt.getTime() <= eventAt.getTime())
    )
      set.subscription = {
        id: subscription.id,
        status: "active",
        plan: found.plan,
        interval: found.interval,
        priceId: found.priceId,
        cancelAtPeriodEnd:
          current?.id === subscription.id ? current.cancelAtPeriodEnd : false,
        ...(found.periodEnd ? { currentPeriodEnd: found.periodEnd } : {}),
        eventAt,
      }
    await users.updateOne({ _id: user._id }, { $set: set }, { session })
  })
}

// customer.subscription.* ------------------------------------------------------

const PLAN_STATUSES = new Set(["active", "trialing", "past_due"])
const ENDED_STATUSES = new Set(["canceled", "incomplete_expired"])

async function syncSubscription(
  subscription: Stripe.Subscription,
  eventAt: Date,
  deleted: boolean
): Promise<void> {
  const items = asRecord(subscription.items).data
  const item = asRecord(Array.isArray(items) ? items[0] : undefined)
  const priceId = idOf(item.price)
  const found = lookupPriceId(priceId)
  const metadata = metadataOf(subscription.metadata)
  const periodEnd =
    dateOf(item.current_period_end) ??
    dateOf(asRecord(subscription as unknown).current_period_end)
  await withLedgerTransaction(async (session) => {
    const user = await findUser(
      idOf(subscription.customer),
      metadata.userId,
      session
    )
    if (!user)
      throw new PermanentWebhookError("subscription for an unknown account")
    const current = user.subscription
    // An older event, or one about a subscription the account replaced.
    if (current && current.id === subscription.id && current.eventAt > eventAt)
      return
    const replaced =
      current !== undefined &&
      current.id !== subscription.id &&
      PLAN_STATUSES.has(current.status)
    if (replaced && (deleted || !PLAN_STATUSES.has(subscription.status))) return
    const { users } = await getCollections()
    const ended = deleted || ENDED_STATUSES.has(subscription.status)
    if (ended) {
      await users.updateOne(
        { _id: user._id },
        {
          $set: {
            plan: "free",
            ...(current
              ? {
                  subscription: {
                    ...current,
                    id: subscription.id,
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
            refType: "stripe_subscription",
            refId: subscription.id,
            note: "Plan ended",
          },
          { session }
        )
      return
    }
    if (found?.kind !== "plan" || !priceId) {
      alert("subscription for a price we do not sell", {
        subscriptionId: subscription.id,
        priceId: priceId ?? "none",
      })
      return
    }
    const record = {
      id: subscription.id,
      status: subscription.status,
      plan: found.plan,
      interval: found.interval,
      priceId,
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
      ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
      eventAt,
    }
    const set: Record<string, unknown> = { subscription: record }
    if (PLAN_STATUSES.has(subscription.status)) {
      set.plan = found.plan
      if (periodEnd) set.planRenewsAt = periodEnd
    }
    await users.updateOne({ _id: user._id }, { $set: set }, { session })
  })
}

// charge.refunded -----------------------------------------------------------------

async function clawbackRefund(charge: Stripe.Charge, now: Date): Promise<void> {
  const paymentIntent = idOf(charge.payment_intent)
  const refunded = charge.amount_refunded ?? 0
  if (refunded <= 0 || !charge.amount) return
  await withLedgerTransaction(async (session) => {
    const { creditLedger, users } = await getCollections()
    const purchase = paymentIntent
      ? await creditLedger.findOne(
          { reason: "topup_purchase", stripePaymentIntentId: paymentIntent },
          { session }
        )
      : null
    let shortfall = 0
    let userObjectId: ObjectId | undefined
    if (purchase) {
      userObjectId = new ObjectId(purchase.userId)
      const ratio = Math.min(1, refunded / charge.amount)
      const target = Math.min(
        purchase.delta,
        Math.round(purchase.delta * ratio)
      )
      const earlier = await creditLedger
        .find(
          { reason: "stripe_refund", stripePaymentIntentId: paymentIntent },
          { session }
        )
        .toArray()
      const already = earlier.reduce((sum, entry) => sum - entry.delta, 0)
      const want = Math.max(0, target - already)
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
            reason: "stripe_refund",
            refType: "stripe_charge",
            refId: `${charge.id}:${refunded}`,
            note:
              shortfall > 0
                ? `Refund; ${shortfall} credits already spent`
                : "Refund",
            ...(paymentIntent ? { stripePaymentIntentId: paymentIntent } : {}),
          },
          { session }
        )
    } else {
      // A subscription payment (or one we did not sell): flag only.
      const user = await findUser(idOf(charge.customer), undefined, session)
      userObjectId = user?._id
    }
    if (!userObjectId) {
      alert("refund for an unknown account", { chargeId: charge.id })
      return
    }
    await users.updateOne(
      { _id: userObjectId },
      {
        $set: {
          billingReview: {
            reason: purchase ? "topup_refunded" : "payment_refunded",
            shortfall,
            flaggedAt: now,
            ref: charge.id,
          },
        },
      },
      { session }
    )
    if (shortfall > 0)
      alert("refund clawback short: credits already spent", {
        chargeId: charge.id,
        shortfall,
      })
  })
}

// affiliates and revenue (decision 13.30) ------------------------------------------

async function recordTopupPayment(
  session: Stripe.Checkout.Session,
  eventAt: Date,
  now: Date
): Promise<void> {
  if (session.mode !== "payment" || session.payment_status !== "paid") return
  const metadata = metadataOf(session.metadata)
  if (metadata.kind !== "topup") return
  const userId = validUserId(metadata.userId ?? session.client_reference_id)
  if (!userId) return
  await recordPayment(
    {
      source: "stripe_checkout_session",
      sourceId: session.id,
      userId,
      kind: "topup",
      ...sessionFacts(session),
      paidAt: eventAt,
      ...(metadata.affiliateCode
        ? { metadataCode: metadata.affiliateCode }
        : {}),
    },
    now
  )
}

async function recordSubscriptionPayment(
  invoice: Stripe.Invoice,
  eventAt: Date,
  now: Date
): Promise<void> {
  if (!invoice.id || (invoice.amount_paid ?? 0) <= 0) return
  if (!invoicePlan(invoice)) return
  const subscription = invoiceSubscription(invoice)
  if (!subscription.id) return
  const user = await findUser(
    idOf(invoice.customer),
    subscription.metadata.userId
  )
  if (!user) return
  await recordPayment(
    {
      source: "stripe_invoice",
      sourceId: invoice.id,
      userId: user._id.toHexString(),
      kind: "subscription",
      ...invoiceFacts(invoice),
      paidAt: dateOf(invoice.status_transitions?.paid_at) ?? eventAt,
      ...(subscription.metadata.affiliateCode
        ? { metadataCode: subscription.metadata.affiliateCode }
        : {}),
    },
    now
  )
}

// The route ------------------------------------------------------------------------

async function applyEvent(
  event: Stripe.Event,
  deps: Required<StripeWebhookDeps>
): Promise<void> {
  const eventAt = new Date(event.created * 1000)
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await grantTopup(event.data.object, deps)
      return recordTopupPayment(event.data.object, eventAt, deps.now())
    case "invoice.paid":
      await applyInvoicePaid(event.data.object, eventAt)
      return recordSubscriptionPayment(event.data.object, eventAt, deps.now())
    case "customer.subscription.created":
    case "customer.subscription.updated":
      return syncSubscription(event.data.object, eventAt, false)
    case "customer.subscription.deleted":
      return syncSubscription(event.data.object, eventAt, true)
    case "charge.refunded":
      await clawbackRefund(event.data.object, deps.now())
      await recordRefund(event.data.object, deps.now())
      return
    default:
      return
  }
}

type Claim = "claimed" | "duplicate" | "busy"

async function claimEvent(event: Stripe.Event, now: Date): Promise<Claim> {
  const { stripeEvents } = await getCollections()
  try {
    await stripeEvents.insertOne({
      _id: event.id,
      type: event.type,
      status: "processing",
      processedAt: now,
      receivedAt: now,
      attempts: 1,
    })
    return "claimed"
  } catch (caught) {
    if ((caught as { code?: unknown }).code !== 11000) throw caught
  }
  const existing = await stripeEvents.findOne({ _id: event.id })
  if (
    !existing ||
    existing.status === undefined ||
    existing.status === "processed"
  )
    return "duplicate"
  const stale = now.getTime() - existing.processedAt.getTime() > STALE_CLAIM_MS
  if (existing.status === "processing" && !stale) return "busy"
  const reclaimed = await stripeEvents.updateOne(
    {
      _id: event.id,
      status: existing.status,
      processedAt: existing.processedAt,
    },
    { $set: { status: "processing", processedAt: now }, $inc: { attempts: 1 } }
  )
  return reclaimed.modifiedCount === 1 ? "claimed" : "busy"
}

export async function handleStripeWebhook(
  request: Request,
  options: StripeWebhookDeps = {}
): Promise<Response> {
  const deps: Required<StripeWebhookDeps> = {
    defer:
      options.defer ??
      ((task) => {
        void task().catch(() => undefined)
      }),
    now: options.now ?? (() => new Date()),
  }
  const secret = getEnv().STRIPE_WEBHOOK_SECRET
  if (!secret) {
    console.error("[billing] STRIPE_WEBHOOK_SECRET is not set")
    return json(503, { error: "Billing isn't configured." })
  }
  const signature = request.headers.get("stripe-signature")
  if (!signature) return json(400, { error: "Missing signature." })
  const raw = await request.text()
  let event: Stripe.Event
  try {
    event = stripeWebhooks.constructEvent(raw, signature, secret)
  } catch {
    return json(400, { error: "Invalid signature." })
  }
  if (!isDatabaseConfigured()) {
    console.error("[billing] MongoDB is not configured")
    return json(503, { error: "Billing isn't configured." })
  }

  let claim: Claim
  try {
    claim = await claimEvent(event, deps.now())
  } catch (caught) {
    console.error("[billing] could not record the Stripe event", {
      eventId: event.id,
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    return json(500, { error: "Try again." })
  }
  if (claim === "duplicate")
    return json(200, { received: true, duplicate: true })
  if (claim === "busy") return json(409, { error: "Event is being processed." })

  const { stripeEvents } = await getCollections()
  try {
    await applyEvent(event, deps)
    await stripeEvents.updateOne(
      { _id: event.id },
      {
        $set: { status: "processed", processedAt: deps.now() },
        $unset: { error: "" },
      }
    )
    return json(200, { received: true })
  } catch (caught) {
    const name = caught instanceof Error ? caught.name : typeof caught
    if (caught instanceof PermanentWebhookError) {
      alert(`Stripe event not applied: ${caught.message}`, {
        eventId: event.id,
        type: event.type,
      })
      await stripeEvents
        .updateOne(
          { _id: event.id },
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
    console.error("[billing] Stripe event failed; Stripe will retry", {
      eventId: event.id,
      type: event.type,
      name,
    })
    await stripeEvents
      .updateOne(
        { _id: event.id },
        { $set: { status: "failed", processedAt: deps.now(), error: name } }
      )
      .catch(() => undefined)
    return json(500, { error: "Try again." })
  }
}
