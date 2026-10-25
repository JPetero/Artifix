import "server-only"

import type { ModelEntry, PlatformRequest } from "@/generation/catalog/types"
import { BILLING_ERROR_CODES, BILLING_MESSAGES } from "@/lib/billing/errors"
import { withVideoDurations } from "@/lib/billing/media-duration"
import { priceFor, ruleForWorkflow } from "@/lib/billing/price"
import { getPricingTable } from "@/lib/billing/pricing-table"
import type { GenerationMedia, TokenReserve } from "@/lib/db/schemas"
import { UserError } from "@/lib/studio/action-result"

/**
 * The submit price (brief §7, decision 13.13): the same pure `priceFor` the
 * Generate button uses, over the rules in `model_pricing` (overrides
 * included) and the lengths of the attached videos, recomputed on the
 * server. The client's price is never trusted. The `/estimate` guard runs
 * later, once the exact body is built (price-guard.ts).
 */

export type PriceInput = {
  userId: string
  model: ModelEntry
  settings: Record<string, unknown>
  media: GenerationMedia[]
  request: PlatformRequest
  /** The catalog workflow the request resolved to. */
  workflowId?: string
  /** The trimmed prompt, for per-character rules (text to speech). */
  prompt?: string
}

/**
 * The run's price: whole credits, the API USD cost they come from, and
 * Higgsfield's consumer price when the configuration has one (the
 * `/estimate` guard prices the estimate against it, decision 13.31).
 */
export type SubmissionPrice = {
  credits: number
  usd?: number
  hfUsd?: number
  /** A token reserve (decision 13.36): what the settle prices the usage with. */
  reserve?: TokenReserve
}

/**
 * The price of this submission (credits: a non-negative integer). Throws a
 * UserError with PRICE_UNAVAILABLE when the model or configuration has no
 * price, and when a billed video's length cannot be read.
 */
export async function priceForSubmission(
  input: PriceInput
): Promise<SubmissionPrice> {
  const rules = await getPricingTable()
  const media = await withVideoDurations(input.userId, input.media)
  const quote = priceFor(input.model, input.settings, media, rules, {
    ...(input.workflowId ? { workflowId: input.workflowId } : {}),
    ...(input.prompt !== undefined ? { textLength: input.prompt.length } : {}),
  })
  if (!quote)
    throw new UserError(BILLING_MESSAGES.priceUnavailable, {
      code: BILLING_ERROR_CODES.PRICE_UNAVAILABLE,
    })
  if (quote.missingDurations > 0)
    throw new UserError(BILLING_MESSAGES.durationUnknown, {
      code: BILLING_ERROR_CODES.PRICE_UNAVAILABLE,
    })
  const rule = quote.upTo
    ? ruleForWorkflow(rules.models[input.model.id]!, quote.workflowId)
    : null
  return {
    credits: quote.credits,
    usd: quote.usd,
    ...(quote.hfUsd !== undefined ? { hfUsd: quote.hfUsd } : {}),
    ...(rule?.type === "token_reserve" && quote.tokens
      ? {
          reserve: {
            usd: quote.usd,
            tokens: quote.tokens,
            ...(quote.hfUsd !== undefined ? { hfUsd: quote.hfUsd } : {}),
            usdPerMillion: { ...rule.usdPerMillion },
            policy: {
              markup: rules.markup,
              creditUsd: rules.creditUsd,
              targetShare: rules.targetShare,
              floorCreditsPerUsd: rules.floorCreditsPerUsd,
            },
          },
        }
      : {}),
  }
}
