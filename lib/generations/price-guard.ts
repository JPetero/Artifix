import "server-only"

import { BILLING_ERROR_CODES, BILLING_MESSAGES } from "@/lib/billing/errors"
import { ESTIMATE_GUARD } from "@/lib/billing/plans"
import { creditsFor } from "@/lib/billing/price"
import { getPricingTable } from "@/lib/billing/pricing-table"
import type { HiggsfieldClient } from "@/lib/higgsfield/client"
import { HiggsfieldError } from "@/lib/higgsfield/errors"
import { UserError } from "@/lib/studio/action-result"

/**
 * The `/estimate` guard (decision 13.13). With the platform key configured,
 * every priced submit asks `POST /estimate/{path}` with the exact body it
 * is about to send:
 *
 * - the estimate priced like our price (the same consumer reference, the
 *   same no-loss floor, decision 13.31) > our price × (1 + tolerance): refused with
 *   PRICE_CHANGED before anything is debited, and the operator is alerted
 *   to update the rule. We never charge more than the price shown;
 * - the estimate errors or times out: our price stands;
 * - otherwise the submit goes ahead at our price.
 */

export type EstimateGuardInput = {
  client: HiggsfieldClient
  modelId: string
  path: string
  /** The serialized body the submit will send. */
  body: string
  /** Our price in credits. */
  cost: number
  /** Higgsfield's consumer price for this configuration, when referenced. */
  hfUsd?: number
}

export type EstimateGuardResult =
  | { outcome: "skipped" }
  | { outcome: "unavailable" }
  | { outcome: "ok"; estimateCredits: number }

export async function guardEstimate(
  input: EstimateGuardInput
): Promise<EstimateGuardResult> {
  if (input.cost <= 0) return { outcome: "skipped" }
  let usd: number
  try {
    usd = (
      await input.client.estimate(input.path, input.body, {
        timeoutMs: ESTIMATE_GUARD.timeoutMs,
        attempts: ESTIMATE_GUARD.attempts,
      })
    ).usd
  } catch (caught) {
    console.warn("[billing] estimate unavailable; the catalog price stands", {
      path: input.path,
      status: caught instanceof HiggsfieldError ? caught.status : "error",
    })
    return { outcome: "unavailable" }
  }
  const rules = await getPricingTable()
  const estimateCredits = creditsFor(usd, input.hfUsd, rules).credits
  if (estimateCredits > input.cost * (1 + ESTIMATE_GUARD.tolerance)) {
    console.error(
      "[billing][alert] estimate exceeds our price; update model_pricing",
      {
        modelId: input.modelId,
        path: input.path,
        price: input.cost,
        estimateCredits,
        estimateUsd: usd,
      }
    )
    throw new UserError(BILLING_MESSAGES.priceChanged, {
      code: BILLING_ERROR_CODES.PRICE_CHANGED,
      details: { cost: input.cost },
    })
  }
  return { outcome: "ok", estimateCredits }
}
