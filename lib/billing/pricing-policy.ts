import type { PricingRules } from "./price"
import {
  INTERVALS,
  PAID_PLAN_IDS,
  PLAN_IDS,
  PLANS,
  subscriptionCreditsPerUsd,
} from "./plans"

/**
 * The pricing policy (owner decision, decisions.md 13.31): every model and
 * configuration costs 30% less than Higgsfield's consumer price on
 * higgsfield.ai, and never sells at a loss. Pure and client-safe; the
 * numbers live here and only here.
 *
 *   target  = ceil(targetShare × hfUsd / CREDIT_USD_VALUE)
 *   floor   = ceil(apiUsd × (1 + minMargin) / worstNetUsdPerCredit)
 *   credits = max(target, floor)
 *
 * - `hfUsd` is Higgsfield's consumer price for the same model and
 *   configuration, in USD (their credits × the reference credit price in
 *   docs/research/higgsfield-consumer-prices.json: the Pro plan billed
 *   monthly). It reaches `priceFor` as the model's `reference` in
 *   `model_pricing` (seeded by `pnpm db:seed:pricing`).
 * - A model or configuration with no reference uses CREDIT_MARKUP instead
 *   of the target, and the floor still applies.
 * - `apiUsd` is what the Higgsfield API bills us (the `model_pricing` rule).
 * - CREDIT_USD_VALUE stays the list value of a credit ($0.01).
 *
 * Both terms are linear in the request's size, so the price is
 * `ceil(apiUsd × max(targetCreditsPerApiUsd, floorCreditsPerUsd))`.
 */
export const PRICING_POLICY = {
  /** Our USD price as a share of Higgsfield's consumer price: 30% under. */
  targetShare: 0.7,
  /**
   * Referred customers pay 10% less (affiliate program), so a credit
   * bought through a referral brings in 90% of its list price.
   */
  affiliateDiscount: 0.1,
  /** The affiliate's commission: 10% of what the referred customer pays, for 12 months. */
  affiliateCommission: 0.1,
  /**
   * Payment fees as a share of the charge. Set when Stripe was the
   * provider (2.9% + 30¢ plus international cards and conversion). Paddle,
   * the merchant of record since decision 13.39, takes a larger cut (its
   * pricing page lists 5% + 50¢): the owner reviews this rate before launch.
   */
  cardFeeRate: 0.035,
  /** The least we keep over the API cost in that worst case. */
  minMargin: 0.05,
} as const

export type PricingPolicy = {
  targetShare: number
  affiliateDiscount: number
  affiliateCommission: number
  cardFeeRate: number
  minMargin: number
}

/**
 * The cheapest credit we sell, in USD: the lowest price per credit of any
 * plan (monthly or annual) and any pack (plans.ts). Today that is Ultra
 * billed annually ($720 for 95,400 credits).
 */
export function cheapestUsdPerCredit(): number {
  let cheapest = Infinity
  for (const plan of PAID_PLAN_IDS)
    for (const interval of INTERVALS)
      cheapest = Math.min(
        cheapest,
        1 / subscriptionCreditsPerUsd(plan, interval)
      )
  for (const plan of PLAN_IDS)
    cheapest = Math.min(cheapest, 1 / PLANS[plan].topupCreditsPerUsd)
  return cheapest
}

/**
 * What one credit brings in, in the worst realistic case: the cheapest
 * credit, bought through an affiliate (discount off the price, then the
 * commission on what was paid), less card fees on the charge.
 */
export function worstNetUsdPerCredit(
  policy: PricingPolicy = PRICING_POLICY
): number {
  const paid = cheapestUsdPerCredit() * (1 - policy.affiliateDiscount)
  return paid * (1 - policy.affiliateCommission - policy.cardFeeRate)
}

/** Credits per API USD below which a run would lose money: (1 + minMargin) / worst net. */
export function floorCreditsPerUsd(
  policy: PricingPolicy = PRICING_POLICY
): number {
  return (1 + policy.minMargin) / worstNetUsdPerCredit(policy)
}

/**
 * The conversion that travels with the pricing rules (server and browser
 * price alike): CREDIT_MARKUP and CREDIT_USD_VALUE from the env, plus the
 * target share and the no-loss floor from this policy.
 */
export function pricingConversion(input: {
  markup: number
  creditUsd: number
}): Omit<PricingRules, "models"> {
  return {
    markup: input.markup,
    creditUsd: input.creditUsd,
    targetShare: PRICING_POLICY.targetShare,
    // Rounded up, so the rounding never lowers the floor.
    floorCreditsPerUsd: Math.ceil(floorCreditsPerUsd() * 1e6) / 1e6,
  }
}
