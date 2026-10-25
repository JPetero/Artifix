import "server-only"

import { applyLedgerEntry, withLedgerTransaction } from "@/lib/billing/ledger"
import { creditsFor, tokensUsd } from "@/lib/billing/price"
import { getCollections } from "@/lib/db/collections"
import type { TokenReserve, TokenUsage } from "@/lib/db/schemas"

import { debitRefIds, GENERATION_REF_TYPE } from "./credits"

/**
 * Settling a token reserve (decision 13.36). A token-billed run (a
 * `token_reserve` rule, GPT Image 2.5) was debited its upper bound at
 * submit. Once the provider reports the usage, the actual cost is priced
 * with the rates and policy stored on the run, and the unused part goes
 * back through the ledger:
 *
 * - `generation_settle` entries, one per debit entry (refType generation,
 *   the debit's refId), so the credits return to the buckets they came from
 *   (the bucket debited last is refilled first) and the ledger's unique
 *   index makes the refund happen exactly once;
 * - the run records `usage`, `actualUsd`, `actualCredits` and `settledAt`,
 *   and `cost` drops to what was finally charged, in the same transaction.
 *
 * Never more than the reserve: usage above it keeps the reserve as the
 * charge and raises an operator alert (raise the rule's bounds). Admin runs
 * (waived) record the actual cost and refund nothing. Idempotent: a second
 * call (a duplicate completion) finds `settledAt` and changes nothing.
 */

export type SettleOutcome =
  | { kind: "settled"; refunded: number; actualCredits: number }
  | { kind: "over_reserve"; actualCredits: number }
  | { kind: "skipped"; reason: string }

/** The actual credits for `usage` under the run's stored rates and policy. */
export function actualCost(
  reserve: TokenReserve,
  usage: TokenUsage
): { usd: number; credits: number } {
  const usd = tokensUsd(usage, reserve.usdPerMillion)
  return {
    usd,
    credits: creditsFor(usd, reserve.hfUsd, reserve.policy).credits,
  }
}

export async function settleTokenReserve(
  generationId: string,
  usage: TokenUsage | undefined,
  now: Date = new Date()
): Promise<SettleOutcome> {
  const { generations } = await getCollections()
  const doc = await generations.findOne(
    { _id: generationId },
    {
      projection: {
        userId: 1,
        status: 1,
        cost: 1,
        modelId: 1,
        chargeWaived: 1,
        reservedCredits: 1,
        tokenReserve: 1,
        settledAt: 1,
      },
    }
  )
  if (!doc?.tokenReserve || doc.reservedCredits === undefined)
    return { kind: "skipped", reason: "no reserve" }
  if (doc.settledAt) return { kind: "skipped", reason: "already settled" }
  if (doc.status !== "completed")
    return { kind: "skipped", reason: "not completed" }
  if (!usage) {
    console.warn("[billing] token usage missing; the reserve stands", {
      generationId,
      modelId: doc.modelId,
    })
    return { kind: "skipped", reason: "no usage" }
  }

  const actual = actualCost(doc.tokenReserve, usage)
  const reserved = doc.reservedCredits
  const over =
    actual.credits > reserved || actual.usd > doc.tokenReserve.usd + 1e-9
  if (over)
    console.error("[billing][alert] token usage above the reserve", {
      generationId,
      modelId: doc.modelId,
      reservedCredits: reserved,
      actualCredits: actual.credits,
      reservedUsd: doc.tokenReserve.usd,
      actualUsd: actual.usd,
      usage,
    })
  const charged = doc.chargeWaived ? 0 : Math.min(reserved, actual.credits)
  const refund = doc.chargeWaived ? 0 : Math.max(0, doc.cost - charged)

  return withLedgerTransaction(async (session) => {
    const claimed = await generations.updateOne(
      { _id: generationId, settledAt: { $exists: false } },
      {
        $set: {
          usage,
          actualUsd: actual.usd,
          actualCredits: actual.credits,
          settledAt: now,
          cost: doc.chargeWaived ? doc.cost : charged,
          updatedAt: now,
        },
      },
      { session }
    )
    if (claimed.modifiedCount !== 1)
      return { kind: "skipped", reason: "already settled" } as const
    if (refund > 0) {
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
        .sort({ createdAt: -1, _id: -1 })
        .toArray()
      let left = refund
      for (const debit of debits) {
        if (left <= 0) break
        const amount = Math.min(left, -debit.delta)
        if (amount <= 0) continue
        await applyLedgerEntry(
          {
            userId: debit.userId,
            delta: amount,
            bucket: debit.bucket,
            reason: "generation_settle",
            refType: GENERATION_REF_TYPE,
            refId: debit.refId,
          },
          { session }
        )
        left -= amount
      }
    }
    return over
      ? ({ kind: "over_reserve", actualCredits: actual.credits } as const)
      : ({
          kind: "settled",
          refunded: refund,
          actualCredits: actual.credits,
        } as const)
  })
}
