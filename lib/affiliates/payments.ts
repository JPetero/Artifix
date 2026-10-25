import "server-only"

import type { ClientSession, WithId } from "mongodb"
import type Stripe from "stripe"

import { withLedgerTransaction } from "@/lib/billing/ledger"
import { getStripe, isStripeConfigured } from "@/lib/billing/stripe"
import { getCollections } from "@/lib/db/collections"
import type {
  AffiliateEarningDocument,
  AffiliateReferralDocument,
  BillingPaymentDocument,
} from "@/lib/db/schemas"
import { UserError } from "@/lib/studio/action-result"
import { isDuplicateKeyError } from "@/lib/studio/server-db"

import { checkCodeForBuyer, parseCode } from "./codes"
import { addDays, addMonths, holdDays, monthsLeft } from "./config"
import { ensureCoupon, syncCodeToStripe } from "./stripe-sync"

/**
 * Attribution, discounts and commissions (decision 13.30).
 *
 * - Checkout: a customer with an open referral window gets the discount on
 *   every checkout (a subscription gets a coupon for the months left); a
 *   customer without a referral gets the applied code's promotion code.
 *   Either way `allow_promotion_codes` is off, so codes never stack, and the
 *   code travels in the session and subscription metadata.
 * - Webhook: every paid invoice and paid top-up is stored in
 *   `billing_payments`. The first one carrying a code creates the
 *   customer's referral (once, for life). Payments inside the window credit
 *   `commissionPercent` of the net paid (after the discount, excluding tax)
 *   as a pending commission, idempotent on the Stripe id.
 * - Refunds reverse the matching share of the commission.
 */

export type ReferralRecord = WithId<AffiliateReferralDocument>

export const CODE_UNAVAILABLE =
  "Your code can't be applied right now. Try again in a minute, or remove it to continue."

export async function getReferral(
  customerUserId: string,
  session?: ClientSession
): Promise<ReferralRecord | null> {
  const { affiliateReferrals } = await getCollections()
  return affiliateReferrals.findOne({ customerUserId }, { session })
}

export type CheckoutDiscount = {
  code: string
  discounts: Stripe.Checkout.SessionCreateParams.Discount[]
  metadata: { affiliateCode: string }
}

/**
 * The discount for `userId`'s checkout, or null. `appliedCode` is the code
 * from the visitor's cookie; an existing referral wins over it.
 */
export async function resolveCheckoutDiscount(
  stripe: Stripe,
  userId: string,
  appliedCode: string | null | undefined,
  mode: "subscription" | "payment",
  now = new Date()
): Promise<CheckoutDiscount | null> {
  const referral = await getReferral(userId)
  if (referral) {
    if (referral.windowEndsAt <= now) return null
    const months =
      mode === "subscription" ? monthsLeft(now, referral.windowEndsAt) : 1
    const coupon = await ensureCoupon(stripe, referral.discountPercent, months)
    return {
      code: referral.code,
      discounts: [{ coupon }],
      metadata: { affiliateCode: referral.code },
    }
  }
  const code = appliedCode ? parseCode(appliedCode) : null
  if (!code) return null
  const check = await checkCodeForBuyer(code, userId)
  // A stale cookie (own code, deactivated) simply does not apply.
  if (!check.ok) return null
  const record =
    check.record.stripePromotionCodeId && check.record.stripeSync === "synced"
      ? check.record
      : await syncCodeToStripe(check.record)
  if (!record.stripePromotionCodeId) throw new UserError(CODE_UNAVAILABLE)
  return {
    code: record.code,
    discounts: [{ promotion_code: record.stripePromotionCodeId }],
    metadata: { affiliateCode: record.code },
  }
}

// The webhook side ----------------------------------------------------------

export type PaymentFacts = {
  source: BillingPaymentDocument["source"]
  sourceId: string
  userId: string
  kind: BillingPaymentDocument["kind"]
  currency: string
  discountCents: number
  taxCents: number
  paidCents: number
  paidAt: Date
  paymentIntentId?: string
  /** The code our checkout put in the metadata, if any. */
  metadataCode?: string
}

function sum(values: unknown): number {
  if (!Array.isArray(values)) return 0
  let total = 0
  for (const item of values) {
    const amount = (item as { amount?: unknown })?.amount
    if (typeof amount === "number" && Number.isFinite(amount)) total += amount
  }
  return total
}

function idOf(value: unknown): string | undefined {
  if (typeof value === "string" && value) return value
  const id = (value as { id?: unknown } | null)?.id
  return typeof id === "string" && id ? id : undefined
}

/** The amounts of a paid invoice. Tax is pro-rated when less than the total was paid. */
export function invoiceFacts(
  invoice: Stripe.Invoice
): Pick<
  PaymentFacts,
  "currency" | "discountCents" | "taxCents" | "paidCents" | "paymentIntentId"
> {
  const paid = Math.max(0, invoice.amount_paid ?? 0)
  const total = Math.max(0, invoice.total ?? paid)
  const tax = sum(invoice.total_taxes)
  const taxPaid =
    total > 0 ? Math.round((tax * Math.min(paid, total)) / total) : 0
  const payments = (invoice as { payments?: { data?: unknown[] } }).payments
  let paymentIntentId: string | undefined
  for (const raw of payments?.data ?? []) {
    const payment = (raw as { payment?: { payment_intent?: unknown } })?.payment
    paymentIntentId = idOf(payment?.payment_intent)
    if (paymentIntentId) break
  }
  return {
    currency: invoice.currency ?? "usd",
    discountCents: Math.max(0, sum(invoice.total_discount_amounts)),
    taxCents: Math.max(0, taxPaid),
    paidCents: paid,
    ...(paymentIntentId ? { paymentIntentId } : {}),
  }
}

/** The amounts of a paid Checkout Session in payment mode. */
export function sessionFacts(
  session: Stripe.Checkout.Session
): Pick<
  PaymentFacts,
  "currency" | "discountCents" | "taxCents" | "paidCents" | "paymentIntentId"
> {
  const details = session.total_details
  const paymentIntentId = idOf(session.payment_intent)
  return {
    currency: session.currency ?? "usd",
    discountCents: Math.max(0, details?.amount_discount ?? 0),
    taxCents: Math.max(0, details?.amount_tax ?? 0),
    paidCents: Math.max(0, session.amount_total ?? 0),
    ...(paymentIntentId ? { paymentIntentId } : {}),
  }
}

/**
 * Creates the customer's referral from `code` if they have none: the code
 * must exist, be active, have room and not be their own. Returns the
 * referral that applies (new or existing), or null.
 */
async function attribute(
  facts: PaymentFacts,
  now: Date
): Promise<ReferralRecord | null> {
  const existing = await getReferral(facts.userId)
  if (existing) return existing
  const code = facts.metadataCode ? parseCode(facts.metadataCode) : null
  if (!code) return null
  const check = await checkCodeForBuyer(code, facts.userId)
  if (!check.ok) {
    console.warn("[affiliates] code in metadata not attributed", {
      code,
      sourceId: facts.sourceId,
      reason: check.message,
    })
    return null
  }
  const record = check.record
  try {
    return await withLedgerTransaction(async (session) => {
      const { affiliateCodes, affiliateReferrals } = await getCollections()
      const again = await getReferral(facts.userId, session)
      if (again) return again
      const counted = await affiliateCodes.updateOne(
        {
          _id: record._id,
          active: true,
          $or: [
            { maxRedemptions: { $exists: false } },
            { $expr: { $lt: ["$redemptions", "$maxRedemptions"] } },
          ],
        },
        { $inc: { redemptions: 1 }, $set: { updatedAt: now } },
        { session }
      )
      if (counted.modifiedCount !== 1) return null
      const doc: AffiliateReferralDocument = {
        customerUserId: facts.userId,
        code: record.code,
        affiliateUserId: record.affiliateUserId,
        discountPercent: record.discountPercent,
        commissionPercent: record.commissionPercent,
        firstPaidAt: facts.paidAt,
        windowEndsAt: addMonths(facts.paidAt, record.windowMonths),
        sourceType: facts.source,
        sourceId: facts.sourceId,
        createdAt: now,
      }
      const { insertedId } = await affiliateReferrals.insertOne(doc, {
        session,
      })
      return { _id: insertedId, ...doc }
    })
  } catch (caught) {
    // A concurrent delivery attributed the customer first.
    if (isDuplicateKeyError(caught)) return getReferral(facts.userId)
    throw caught
  }
}

/**
 * Records a customer payment (idempotent on its Stripe id) and credits the
 * commission when it falls inside the customer's referral window.
 */
export async function recordPayment(
  facts: PaymentFacts,
  now = new Date()
): Promise<{ commissionCents: number }> {
  const { affiliateEarnings, billingPayments } = await getCollections()
  const netCents = Math.max(0, facts.paidCents - facts.taxCents)
  await billingPayments.updateOne(
    { source: facts.source, sourceId: facts.sourceId },
    {
      $setOnInsert: {
        source: facts.source,
        sourceId: facts.sourceId,
        userId: facts.userId,
        kind: facts.kind,
        currency: facts.currency,
        grossCents: netCents + facts.discountCents,
        discountCents: facts.discountCents,
        taxCents: facts.taxCents,
        paidCents: facts.paidCents,
        netCents,
        refundedCents: 0,
        paidAt: facts.paidAt,
        createdAt: now,
      },
      $set: {
        updatedAt: now,
        ...(facts.paymentIntentId
          ? { stripePaymentIntentId: facts.paymentIntentId }
          : {}),
      },
    },
    { upsert: true }
  )
  if (facts.paidCents <= 0) return { commissionCents: 0 }
  const referral = await attribute(facts, now)
  if (!referral) return { commissionCents: 0 }
  if (facts.paidAt >= referral.windowEndsAt) return { commissionCents: 0 }
  if (referral.affiliateUserId === facts.userId) return { commissionCents: 0 }
  if (facts.currency !== "usd") {
    console.error("[affiliates][alert] commission skipped: not USD", {
      sourceId: facts.sourceId,
    })
    return { commissionCents: 0 }
  }
  // Rounded down: we never pay more than the percentage.
  const commissionCents = Math.floor(
    (netCents * referral.commissionPercent) / 100
  )
  if (commissionCents <= 0) return { commissionCents: 0 }
  const entry: AffiliateEarningDocument = {
    affiliateUserId: referral.affiliateUserId,
    kind: "commission",
    amountCents: commissionCents,
    currency: "usd",
    status: "pending",
    availableAt: addDays(facts.paidAt, holdDays()),
    source: facts.source,
    sourceId: facts.sourceId,
    paymentSourceId: facts.sourceId,
    customerUserId: facts.userId,
    code: referral.code,
    baseCents: netCents,
    createdAt: now,
  }
  try {
    await affiliateEarnings.insertOne(entry)
  } catch (caught) {
    if (!isDuplicateKeyError(caught)) throw caught
  }
  await billingPayments.updateOne(
    { source: facts.source, sourceId: facts.sourceId },
    {
      $set: {
        affiliateCode: referral.code,
        affiliateUserId: referral.affiliateUserId,
        commissionCents,
      },
    }
  )
  return { commissionCents }
}

/** The invoice a PaymentIntent paid (Stripe's InvoicePayments), or undefined. */
async function invoiceForPaymentIntent(
  paymentIntent: string
): Promise<string | undefined> {
  if (!isStripeConfigured()) return undefined
  const list = await getStripe().invoicePayments.list({
    payment: { type: "payment_intent", payment_intent: paymentIntent },
    limit: 1,
  })
  return idOf(list.data[0]?.invoice)
}

/**
 * charge.refunded: stores the refunded amount on the payment and reverses
 * the same share of its commission (a negative entry). A reversal of a
 * pending commission is released with it; one of an available or already
 * withdrawn commission counts at once, so the balance may go negative and
 * is netted against later earnings.
 */
export async function recordRefund(
  charge: Stripe.Charge,
  now = new Date()
): Promise<{ reversedCents: number }> {
  const refunded = charge.amount_refunded ?? 0
  const paymentIntent = idOf(charge.payment_intent)
  if (refunded <= 0 || !charge.amount || !paymentIntent)
    return { reversedCents: 0 }
  const { affiliateEarnings, billingPayments } = await getCollections()
  let payment = await billingPayments.findOne({
    stripePaymentIntentId: paymentIntent,
  })
  if (!payment) {
    const invoiceId = await invoiceForPaymentIntent(paymentIntent)
    if (invoiceId) {
      payment = await billingPayments.findOne({
        source: "stripe_invoice",
        sourceId: invoiceId,
      })
      if (payment)
        await billingPayments.updateOne(
          { _id: payment._id },
          { $set: { stripePaymentIntentId: paymentIntent } }
        )
    }
  }
  if (!payment) return { reversedCents: 0 }
  await billingPayments.updateOne(
    { _id: payment._id },
    { $max: { refundedCents: refunded }, $set: { updatedAt: now } }
  )
  const entries = await affiliateEarnings
    .find({ paymentSourceId: payment.sourceId })
    .toArray()
  const commission = entries.find((entry) => entry.kind === "commission")
  if (!commission) return { reversedCents: 0 }
  const reversed = entries
    .filter((entry) => entry.kind === "reversal")
    .reduce((total, entry) => total - entry.amountCents, 0)
  const ratio = Math.min(1, refunded / charge.amount)
  const target = Math.min(
    commission.amountCents,
    Math.round(commission.amountCents * ratio)
  )
  const want = target - reversed
  if (want <= 0) return { reversedCents: 0 }
  const pending = commission.status === "pending"
  try {
    await affiliateEarnings.insertOne({
      affiliateUserId: commission.affiliateUserId,
      kind: "reversal",
      amountCents: -want,
      currency: "usd",
      status: pending ? "pending" : "available",
      availableAt: pending ? commission.availableAt : now,
      ...(pending ? {} : { releasedAt: now }),
      source: "stripe_refund",
      sourceId: `${charge.id}:${refunded}`,
      paymentSourceId: payment.sourceId,
      ...(commission.customerUserId
        ? { customerUserId: commission.customerUserId }
        : {}),
      ...(commission.code ? { code: commission.code } : {}),
      note: "Refund",
      createdAt: now,
    })
  } catch (caught) {
    if (isDuplicateKeyError(caught)) return { reversedCents: 0 }
    throw caught
  }
  return { reversedCents: want }
}

/** The refund hold: pending entries whose time has come become available. */
export async function releaseHeldEarnings(now = new Date()): Promise<number> {
  const { affiliateEarnings } = await getCollections()
  const result = await affiliateEarnings.updateMany(
    { status: "pending", availableAt: { $lte: now } },
    { $set: { status: "available", releasedAt: now } }
  )
  return result.modifiedCount
}
