import "server-only"

import type { ClientSession, WithId } from "mongodb"

import { withLedgerTransaction } from "@/lib/billing/ledger"
import type { BillingInterval } from "@/lib/billing/plans"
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
import { ensureDiscount, type DiscountTerm } from "./paddle-discounts"

/**
 * Attribution, discounts and commissions (decisions 13.30, 13.39).
 *
 * - Checkout: a customer with an open referral window gets the discount on
 *   every checkout (a subscription gets one for the months left); a
 *   customer without a referral gets the applied code's discount for the
 *   code's window. Either way our server attaches one Paddle discount by id
 *   to the transaction it creates (codes never stack: the discounts are not
 *   enabled for checkout, so none can be typed), and the code travels in
 *   the transaction's `custom_data`, which Paddle copies to the subscription.
 * - Webhook: every completed transaction with a payment is stored in
 *   `billing_payments`. The first one carrying a code creates the
 *   customer's referral (once, for life). Payments inside the window credit
 *   `commissionPercent` of the net paid (Paddle's grand total after the
 *   discount, excluding tax) as a pending commission, idempotent on the
 *   transaction id.
 * - Refunds and chargebacks (approved adjustments) reverse the matching
 *   share of the commission.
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
  /** The Paddle discount (`dsc_…`) to put on the transaction. */
  discountId: string
}

/** What is being bought: a plan's billing interval, or a one-time pack. */
export type CheckoutMode = BillingInterval | "payment"

function termFor(mode: CheckoutMode, months: number): DiscountTerm {
  return mode === "payment" ? { kind: "once" } : { kind: mode, months }
}

async function discountFor(
  percent: number,
  term: DiscountTerm
): Promise<string> {
  try {
    return await ensureDiscount(percent, term)
  } catch (caught) {
    console.error("[affiliates] Paddle discount unavailable", {
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    throw new UserError(CODE_UNAVAILABLE)
  }
}

/**
 * The discount for `userId`'s checkout, or null. `appliedCode` is the code
 * from the visitor's cookie; an existing referral wins over it.
 */
export async function resolveCheckoutDiscount(
  userId: string,
  appliedCode: string | null | undefined,
  mode: CheckoutMode,
  now = new Date()
): Promise<CheckoutDiscount | null> {
  const referral = await getReferral(userId)
  if (referral) {
    if (referral.windowEndsAt <= now) return null
    const months = monthsLeft(now, referral.windowEndsAt)
    return {
      code: referral.code,
      discountId: await discountFor(
        referral.discountPercent,
        termFor(mode, months)
      ),
    }
  }
  const code = appliedCode ? parseCode(appliedCode) : null
  if (!code) return null
  const check = await checkCodeForBuyer(code, userId)
  // A stale cookie (own code, deactivated) simply does not apply.
  if (!check.ok) return null
  return {
    code: check.record.code,
    discountId: await discountFor(
      check.record.discountPercent,
      termFor(mode, check.record.windowMonths)
    ),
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
  /** The code our checkout put in custom_data, if any. */
  metadataCode?: string
}

/** A Paddle amount: a string in the lowest denomination ("1000" is $10). */
export function cents(value: unknown): number {
  const amount =
    typeof value === "string" && /^-?\d+$/.test(value)
      ? Number(value)
      : typeof value === "number"
        ? value
        : 0
  return Number.isSafeInteger(amount) ? amount : 0
}

/**
 * The amounts of a completed Paddle transaction (`details.totals`): paid is
 * the grand total (after the discount and any account credit); tax is
 * pro-rated when less than the total was paid.
 */
export function transactionFacts(
  totals: Record<string, unknown>,
  currency: unknown
): Pick<PaymentFacts, "currency" | "discountCents" | "taxCents" | "paidCents"> {
  const total = Math.max(0, cents(totals.total))
  const paid = Math.max(0, cents(totals.grand_total ?? totals.total))
  const tax = Math.max(0, cents(totals.tax))
  const taxPaid =
    total > 0 ? Math.round((tax * Math.min(paid, total)) / total) : 0
  return {
    currency:
      typeof currency === "string" && currency ? currency.toLowerCase() : "usd",
    discountCents: Math.max(0, cents(totals.discount)),
    taxCents: Math.max(0, taxPaid),
    paidCents: paid,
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
 * Records a customer payment (idempotent on its transaction id) and credits the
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
      $set: { updatedAt: now },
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

export type RefundFacts = {
  /** The adjustment (`adj_…`): one refund or chargeback, applied once. */
  adjustmentId: string
  /** The transaction it refunds (billing_payments.sourceId). */
  transactionId: string
  /** The amount returned to the customer, in cents (tax included). */
  amountCents: number
}

/**
 * An approved refund or chargeback: adds its amount to the payment's
 * refundedCents (once per adjustment) and reverses the same share of the
 * commission (a negative entry). A reversal of a pending commission is
 * released with it; one of an available or already withdrawn commission
 * counts at once, so the balance may go negative and is netted against
 * later earnings.
 */
export async function recordRefund(
  facts: RefundFacts,
  now = new Date()
): Promise<{ reversedCents: number }> {
  if (facts.amountCents <= 0) return { reversedCents: 0 }
  const { affiliateEarnings, billingPayments } = await getCollections()
  const payment = await billingPayments.findOne({
    source: "paddle_transaction",
    sourceId: facts.transactionId,
  })
  if (!payment || payment.paidCents <= 0) return { reversedCents: 0 }
  await billingPayments.updateOne(
    { _id: payment._id, adjustmentIds: { $ne: facts.adjustmentId } },
    {
      $inc: { refundedCents: facts.amountCents },
      $push: { adjustmentIds: facts.adjustmentId },
      $set: { updatedAt: now },
    }
  )
  const entries = await affiliateEarnings
    .find({ paymentSourceId: payment.sourceId })
    .toArray()
  const commission = entries.find((entry) => entry.kind === "commission")
  if (!commission) return { reversedCents: 0 }
  const reversed = entries
    .filter((entry) => entry.kind === "reversal")
    .reduce((total, entry) => total - entry.amountCents, 0)
  const ratio = Math.min(1, facts.amountCents / payment.paidCents)
  const target = Math.round(commission.amountCents * ratio)
  const want = Math.min(target, commission.amountCents - reversed)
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
      source: "paddle_adjustment",
      sourceId: facts.adjustmentId,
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
