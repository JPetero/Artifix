import "server-only"

import { ObjectId, type ClientSession } from "mongodb"

import { applyLedgerEntry, LedgerError } from "@/lib/billing/ledger"
import { CREDIT_POLICY } from "@/lib/billing/plans"
import { getCollections } from "@/lib/db/collections"
import type { CreditBucket } from "@/lib/db/schemas"

/**
 * Generation debits and refunds on the ledger (brief §7, decisions 13.15,
 * 13.28). One logical debit per run, written in the submit transaction:
 * subscription credits first, then top-up credits (CREDIT_POLICY). When
 * neither bucket covers the cost alone, the debit is split into one entry
 * per bucket:
 *
 * - the first bucket's entry: `refType: "generation"`, `refId: generationId`;
 * - the second bucket's entry: `refId: "{generationId}:{bucket}"`.
 *
 * The ledger's unique `{reason, refType, refId}` index makes each entry
 * happen at most once; a refund writes one `generation_refund` per debit
 * entry, with the same refId, so the credits go back to the buckets they
 * came from, exactly once.
 */

export const GENERATION_REF_TYPE = "generation"

export type DebitPart = { bucket: CreditBucket; amount: number; refId: string }

/** The debit split for a balance: pure, so tests and the UI can reason about it. */
export function planDebit(
  generationId: string,
  cost: number,
  credits: { subscription: number; topup: number }
): DebitPart[] | null {
  if (cost <= 0) return []
  const order: CreditBucket[] = CREDIT_POLICY.spendSubscriptionFirst
    ? ["subscription", "topup"]
    : ["topup", "subscription"]
  const available = (bucket: CreditBucket) => Math.max(0, credits[bucket] ?? 0)
  if (available(order[0]!) + available(order[1]!) < cost) return null
  const parts: DebitPart[] = []
  let left = cost
  for (const bucket of order) {
    const take = Math.min(left, available(bucket))
    if (take <= 0) continue
    parts.push({
      bucket,
      amount: take,
      refId: parts.length === 0 ? generationId : `${generationId}:${bucket}`,
    })
    left -= take
    if (left === 0) break
  }
  return parts
}

/**
 * Debits `cost` inside the caller's transaction. Throws LedgerError
 * INSUFFICIENT_CREDITS when both buckets together hold less. Returns the
 * entries' buckets in spending order ([] for a free run).
 */
export async function debitGeneration(
  session: ClientSession,
  userId: string,
  generationId: string,
  cost: number
): Promise<DebitPart[]> {
  if (cost <= 0) return []
  if (!ObjectId.isValid(userId))
    throw new LedgerError("USER_NOT_FOUND", "User not found.")
  const { users } = await getCollections()
  const user = await users.findOne(
    { _id: new ObjectId(userId) },
    { session, projection: { credits: 1 } }
  )
  if (!user) throw new LedgerError("USER_NOT_FOUND", "User not found.")
  const parts = planDebit(generationId, cost, {
    subscription: user.credits?.subscription ?? 0,
    topup: user.credits?.topup ?? 0,
  })
  if (!parts)
    throw new LedgerError("INSUFFICIENT_CREDITS", "Not enough credits.")
  for (const part of parts)
    await applyLedgerEntry(
      {
        userId,
        delta: -part.amount,
        bucket: part.bucket,
        reason: "generation_debit",
        refType: GENERATION_REF_TYPE,
        refId: part.refId,
      },
      { session }
    )
  return parts
}

/** The refIds a run's debit entries can carry. */
export function debitRefIds(generationId: string): string[] {
  return [generationId, `${generationId}:subscription`, `${generationId}:topup`]
}

/**
 * Refunds the run's debit, idempotently: each debit entry gets one refund
 * entry to its own bucket; a second call finds them written and changes
 * nothing. No debit (a free run): no-op. True when this call wrote a refund.
 */
export async function refundGeneration(
  session: ClientSession,
  generationId: string
): Promise<boolean> {
  const { creditLedger } = await getCollections()
  const debits = await creditLedger
    .find(
      {
        reason: "generation_debit",
        refType: GENERATION_REF_TYPE,
        refId: { $in: debitRefIds(generationId) },
      },
      { session }
    )
    .toArray()
  let wrote = false
  for (const debit of debits) {
    if (debit.delta >= 0) continue
    const result = await applyLedgerEntry(
      {
        userId: debit.userId,
        delta: -debit.delta,
        bucket: debit.bucket,
        reason: "generation_refund",
        refType: GENERATION_REF_TYPE,
        refId: debit.refId,
      },
      { session }
    )
    wrote ||= result.created
  }
  return wrote
}
