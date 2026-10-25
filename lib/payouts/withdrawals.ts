import "server-only"

import { ObjectId } from "mongodb"
import { z } from "zod"

import { getAffiliateBalance, IN_FLIGHT } from "@/lib/affiliates/balance"
import { minWithdrawalCents } from "@/lib/affiliates/config"
import { formatCents } from "@/lib/affiliates/format"
import { withLedgerTransaction } from "@/lib/billing/ledger"
import { getCollections } from "@/lib/db/collections"
import type { PayoutRequestDocument } from "@/lib/db/schemas"
import { UserError } from "@/lib/studio/action-result"
import { isDuplicateKeyError } from "@/lib/studio/server-db"

import { isPermanent } from "./http"
import { getProvider } from "./registry"
import { unseal } from "./seal"
import {
  PayoutRejectedError,
  type PayoutRequestRecord,
  type PayoutState,
} from "./types"

/**
 * Withdrawals (decision 13.30): pending_review → approved → processing →
 * paid | failed | canceled. A request reserves the amount from the
 * available balance at once (inside a transaction that locks the
 * affiliate, so two requests never spend the same funds); an admin approves
 * it before any provider call; failure or cancellation returns the funds.
 * Every provider call carries the request's idempotency key.
 */

export const withdrawInputSchema = z.object({
  amountCents: z.int().positive().max(100_000_000),
  methodId: z.string().regex(/^[0-9a-f]{24}$/i),
})

/** Unanswered submit attempts before a payout is held for manual review. */
const MAX_SUBMIT_ATTEMPTS = 5
/** An approved request not claimed this long ago (a crash) is resumed. */
const STALE_MS = 2 * 60_000

export async function requestWithdrawal(
  userId: string,
  data: unknown,
  now = new Date()
): Promise<PayoutRequestRecord> {
  const parsed = withdrawInputSchema.safeParse(data)
  if (!parsed.success) throw new UserError("Enter an amount and a method.")
  const { amountCents, methodId } = parsed.data
  const minimum = minWithdrawalCents()
  if (amountCents < minimum)
    throw new UserError(`The minimum withdrawal is ${formatCents(minimum)}.`)
  const { affiliateAccounts } = await getCollections()
  // The lock document exists before the transaction, so two first requests
  // conflict on an update (retried) rather than race on an insert.
  await affiliateAccounts
    .updateOne(
      { _id: userId },
      { $setOnInsert: { version: 0, updatedAt: now } },
      { upsert: true }
    )
    .catch((caught: unknown) => {
      if (!isDuplicateKeyError(caught)) throw caught
    })
  return withLedgerTransaction(async (session) => {
    const { payoutMethods, payoutRequests } = await getCollections()
    // The lock: concurrent requests by one affiliate conflict here and retry.
    await affiliateAccounts.updateOne(
      { _id: userId },
      { $inc: { version: 1 }, $set: { updatedAt: now } },
      { session }
    )
    const method = await payoutMethods.findOne(
      { _id: new ObjectId(methodId), userId },
      { session }
    )
    if (!method) throw new UserError("Not found.")
    if (method.status !== "active")
      throw new UserError("Finish setting up this payout method first.")
    if (!getProvider(method.method).isConfigured())
      throw new UserError("That payout method isn't available.")
    const open = await payoutRequests.countDocuments(
      { userId, status: { $in: [...IN_FLIGHT] } },
      { session }
    )
    if (open > 0)
      throw new UserError(
        "You already have a withdrawal in progress. Wait for it to finish."
      )
    const balance = await getAffiliateBalance(userId, session)
    if (amountCents > balance.availableCents)
      throw new UserError(
        `You can withdraw up to ${formatCents(Math.max(0, balance.availableCents))}.`
      )
    const _id = new ObjectId()
    const doc: PayoutRequestDocument = {
      userId,
      amountCents,
      currency: "usd",
      methodId,
      method: method.method,
      methodLabel: method.label,
      status: "pending_review",
      idempotencyKey: `payout-${_id.toHexString()}`,
      submitAttempts: 0,
      requestedAt: now,
      updatedAt: now,
    }
    await payoutRequests.insertOne({ _id, ...doc }, { session })
    return { _id, ...doc }
  })
}

function requestId(id: string): ObjectId {
  if (!ObjectId.isValid(id)) throw new UserError("Not found.")
  return new ObjectId(id)
}

/** The affiliate cancels their own request while it awaits review. */
export async function cancelWithdrawal(
  userId: string,
  id: string,
  now = new Date()
): Promise<void> {
  const { payoutRequests } = await getCollections()
  const result = await payoutRequests.updateOne(
    { _id: requestId(id), userId, status: "pending_review" },
    { $set: { status: "canceled", canceledAt: now, updatedAt: now } }
  )
  if (result.matchedCount !== 1)
    throw new UserError("This withdrawal can no longer be canceled.")
}

/** An admin declines a request; the funds return to the available balance. */
export async function rejectWithdrawal(
  adminId: string,
  id: string,
  note: string,
  now = new Date()
): Promise<void> {
  const { payoutRequests } = await getCollections()
  const result = await payoutRequests.updateOne(
    { _id: requestId(id), status: "pending_review" },
    {
      $set: {
        status: "canceled",
        canceledAt: now,
        reviewedBy: adminId,
        reviewedAt: now,
        reviewNote: note,
        updatedAt: now,
      },
    }
  )
  if (result.matchedCount !== 1)
    throw new UserError("This withdrawal is no longer awaiting review.")
}

/**
 * An admin approves a request, then the payout is sent at once. Refused
 * when a refund has since taken the affiliate's balance below zero.
 */
export async function approveWithdrawal(
  adminId: string,
  id: string,
  now = new Date()
): Promise<PayoutRequestRecord> {
  const { payoutRequests } = await getCollections()
  const _id = requestId(id)
  const request = await payoutRequests.findOne({ _id })
  if (!request || request.status !== "pending_review")
    throw new UserError("This withdrawal is no longer awaiting review.")
  const balance = await getAffiliateBalance(request.userId)
  if (balance.availableCents < 0)
    throw new UserError(
      "A refund has since reversed commission this affiliate already reserved. Decline this request."
    )
  const approved = await payoutRequests.findOneAndUpdate(
    { _id, status: "pending_review" },
    {
      $set: {
        status: "approved",
        reviewedBy: adminId,
        reviewedAt: now,
        updatedAt: now,
      },
    },
    { returnDocument: "after" }
  )
  if (!approved)
    throw new UserError("This withdrawal is no longer awaiting review.")
  return executePayout(approved, now)
}

function applyState(state: PayoutState, now: Date) {
  const common = {
    updatedAt: now,
    checkedAt: now,
    ...(state.providerRef ? { providerRef: state.providerRef } : {}),
    ...(state.providerStatus ? { providerStatus: state.providerStatus } : {}),
  }
  if (state.status === "paid")
    return { ...common, status: "paid" as const, paidAt: now }
  if (state.status === "failed")
    return {
      ...common,
      status: "failed" as const,
      failedAt: now,
      failureReason: state.reason.slice(0, 300),
    }
  return {
    ...common,
    status: "processing" as const,
    ...(state.step ? { providerStep: state.step } : {}),
  }
}

/**
 * Sends (or resends, with the same idempotency key) an approved or
 * processing payout to its provider and stores the answer.
 */
export async function executePayout(
  request: PayoutRequestRecord,
  now = new Date()
): Promise<PayoutRequestRecord> {
  const { payoutMethods, payoutRequests } = await getCollections()
  const claimed = await payoutRequests.findOneAndUpdate(
    {
      _id: request._id,
      status: { $in: ["approved", "processing"] },
      updatedAt: request.updatedAt,
    },
    {
      $set: { status: "processing", processingAt: now, updatedAt: now },
      $inc: { submitAttempts: 1 },
    },
    { returnDocument: "after" }
  )
  if (!claimed) {
    const current = await payoutRequests.findOne({ _id: request._id })
    if (!current) throw new UserError("Not found.")
    return current
  }
  // The funds stay reserved (processing) and nothing is resent; an
  // operator settles it from the provider's dashboard (docs/runbook.md).
  const hold = async (unclearAt: Date) => {
    const held = { unclearAt, heldForReview: true, updatedAt: new Date() }
    await payoutRequests.updateOne({ _id: claimed._id }, { $set: held })
    console.error(
      "[payouts][alert] payout outcome unclear; held for manual review",
      { requestId: claimed._id.toHexString(), method: claimed.method }
    )
    return { ...claimed, ...held }
  }
  // Failing returns the funds. That is safe only while no earlier call went
  // unanswered: an unanswered call may have been accepted, and the next
  // withdrawal would then pay the same funds twice (decision 13.35).
  const fail = async (reason: string) => {
    if (claimed.unclearAt) return hold(claimed.unclearAt)
    const set = applyState({ status: "failed", reason }, new Date())
    await payoutRequests.updateOne({ _id: claimed._id }, { $set: set })
    return { ...claimed, ...set }
  }
  const method = await payoutMethods.findOne({
    _id: new ObjectId(claimed.methodId),
    userId: claimed.userId,
  })
  if (!method) return fail("The payout method was removed")
  const provider = getProvider(method.method)
  if (!provider.isConfigured()) return fail("The payout method is unavailable")
  let state: PayoutState
  try {
    state = await provider.createPayout({
      requestId: claimed._id.toHexString(),
      idempotencyKey: claimed.idempotencyKey,
      amountCents: claimed.amountCents,
      currency: "usd",
      method,
      ...(method.sealed ? { secret: unseal(method.sealed) } : {}),
      ...(claimed.providerRef ? { providerRef: claimed.providerRef } : {}),
      ...(claimed.providerStep ? { step: claimed.providerStep } : {}),
    })
  } catch (caught) {
    const name = caught instanceof Error ? caught.name : typeof caught
    if (caught instanceof PayoutRejectedError || isPermanent(caught))
      return fail(
        caught instanceof PayoutRejectedError
          ? caught.message
          : `${method.method} refused the payout`
      )
    console.error("[payouts] provider call failed; will retry", {
      requestId: claimed._id.toHexString(),
      method: method.method,
      name,
    })
    const unclearAt = claimed.unclearAt ?? new Date()
    if (claimed.submitAttempts >= MAX_SUBMIT_ATTEMPTS) return hold(unclearAt)
    // Stays processing without a provider answer; the sync job retries.
    await payoutRequests.updateOne(
      { _id: claimed._id },
      { $set: { unclearAt } }
    )
    return { ...claimed, unclearAt }
  }
  const set = applyState(state, new Date())
  await payoutRequests.updateOne({ _id: claimed._id }, { $set: set })
  return { ...claimed, ...set }
}

/** Asks the provider about one processing payout (or resends it). */
export async function syncWithdrawal(
  request: PayoutRequestRecord,
  now = new Date()
): Promise<PayoutRequestRecord> {
  const { payoutMethods, payoutRequests } = await getCollections()
  if (request.status === "approved") return executePayout(request, now)
  if (request.status !== "processing") return request
  // Held after unclear answers: an operator settles it, nothing is resent.
  if (request.heldForReview) return request
  // Never answered, or a multi-step provider left mid-way (Wise funding).
  if (!request.providerRef || request.providerStep === "created")
    return executePayout(request, now)
  const method = await payoutMethods.findOne({
    _id: new ObjectId(request.methodId),
  })
  const provider = getProvider(request.method)
  try {
    const state = await provider.getStatus(request, method)
    const set = applyState(state, now)
    await payoutRequests.updateOne(
      { _id: request._id, status: "processing" },
      { $set: set }
    )
    return { ...request, ...set }
  } catch (caught) {
    console.error("[payouts] status check failed", {
      requestId: request._id.toHexString(),
      name: caught instanceof Error ? caught.name : typeof caught,
    })
    await payoutRequests.updateOne(
      { _id: request._id },
      { $set: { checkedAt: now } }
    )
    return request
  }
}

/** Admin "Check status" on one payout. */
export async function syncWithdrawalById(id: string): Promise<string> {
  const { payoutRequests } = await getCollections()
  const request = await payoutRequests.findOne({ _id: requestId(id) })
  if (!request) throw new UserError("Not found.")
  return (await syncWithdrawal(request)).status
}

/** The cron's pass over open payouts (oldest check first, batch-limited). */
export async function syncOpenWithdrawals(
  now = new Date(),
  limit = 25
): Promise<{ checked: number; paid: number; failed: number }> {
  const { payoutRequests } = await getCollections()
  const open = await payoutRequests
    .find({
      $or: [
        { status: "processing" },
        {
          status: "approved",
          updatedAt: { $lte: new Date(now.getTime() - STALE_MS) },
        },
      ],
    })
    .sort({ checkedAt: 1, updatedAt: 1 })
    .limit(limit)
    .toArray()
  let paid = 0
  let failed = 0
  for (const request of open) {
    const after = await syncWithdrawal(request, now)
    if (after.status === "paid") paid += 1
    if (after.status === "failed") failed += 1
  }
  return { checked: open.length, paid, failed }
}

/** Provider webhooks: re-checks the payout a delivery names (never trusts its body). */
export async function syncWithdrawalByProviderRef(
  method: PayoutRequestRecord["method"],
  ref: { providerRef?: string; requestId?: string }
): Promise<PayoutRequestRecord | null> {
  const { payoutRequests } = await getCollections()
  const filter = ref.providerRef
    ? { method, providerRef: ref.providerRef }
    : ref.requestId && ObjectId.isValid(ref.requestId)
      ? { method, _id: new ObjectId(ref.requestId) }
      : null
  if (!filter) return null
  const request = await payoutRequests.findOne(filter)
  return request ? syncWithdrawal(request) : null
}
