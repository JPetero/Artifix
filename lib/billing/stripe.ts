import "server-only"

import Stripe from "stripe"

import { getEnv } from "@/lib/env"

import {
  PAID_PLAN_IDS,
  TOPUP_PACK_IDS,
  type BillingInterval,
  type PaidPlanId,
  type TopupPackId,
} from "./plans"

/**
 * The Stripe boundary (brief §8, decision 13.28). Server-only: the secret key
 * never leaves the server. The client is created lazily from
 * STRIPE_SECRET_KEY and pinned to the API version this SDK was built for, so
 * the payload shapes match its types. Without the key every billing action
 * answers "Billing isn't configured" instead of crashing.
 */

export class BillingNotConfiguredError extends Error {
  constructor(what = "STRIPE_SECRET_KEY") {
    super(`Billing is not configured (${what} is unset).`)
    this.name = "BillingNotConfiguredError"
  }
}

/** The API version every request uses (the SDK's own). */
export const STRIPE_API_VERSION = Stripe.API_VERSION

let cached: { key: string; client: Stripe } | undefined

/** True when the secret key is set (checkout and the portal can run). */
export function isStripeConfigured(): boolean {
  return Boolean(getEnv().STRIPE_SECRET_KEY)
}

/** The shared client. Throws BillingNotConfiguredError without a key. */
export function getStripe(): Stripe {
  const key = getEnv().STRIPE_SECRET_KEY
  if (!key) throw new BillingNotConfiguredError()
  if (cached?.key === key) return cached.client
  const client = new Stripe(key, {
    apiVersion: STRIPE_API_VERSION,
    // Looked up per request, so tests can stub the global fetch.
    httpClient: Stripe.createFetchHttpClient((input, init) =>
      globalThis.fetch(input, init)
    ),
    maxNetworkRetries: 2,
    timeout: 20_000,
    appInfo: { name: "Artifix" },
  })
  cached = { key, client }
  return client
}

/** Drops the cached client (tests that change the env). */
export function resetStripeClient(): void {
  cached = undefined
}

/** Webhook signature verification needs no API key, only the endpoint secret. */
export const stripeWebhooks = Stripe.webhooks

// Price ids (STRIPE_PRICE_*, brief §11) -------------------------------------

const PLAN_ENV = {
  starter: {
    monthly: "STRIPE_PRICE_STARTER_MONTHLY",
    annual: "STRIPE_PRICE_STARTER_ANNUAL",
  },
  plus: {
    monthly: "STRIPE_PRICE_PLUS_MONTHLY",
    annual: "STRIPE_PRICE_PLUS_ANNUAL",
  },
  ultra: {
    monthly: "STRIPE_PRICE_ULTRA_MONTHLY",
    annual: "STRIPE_PRICE_ULTRA_ANNUAL",
  },
} as const satisfies Record<PaidPlanId, Record<BillingInterval, string>>

const PACK_ENV = {
  small: "STRIPE_PRICE_TOPUP_SMALL",
  medium: "STRIPE_PRICE_TOPUP_MEDIUM",
  large: "STRIPE_PRICE_TOPUP_LARGE",
} as const satisfies Record<TopupPackId, string>

export function planPriceId(
  plan: PaidPlanId,
  interval: BillingInterval
): string | undefined {
  return getEnv()[PLAN_ENV[plan][interval]]
}

export function packPriceId(pack: TopupPackId): string | undefined {
  return getEnv()[PACK_ENV[pack]]
}

export type PriceLookup =
  | { kind: "plan"; plan: PaidPlanId; interval: BillingInterval }
  | { kind: "pack"; pack: TopupPackId }

/** What a Stripe price id sells, by the env mapping; null for any other price. */
export function lookupPriceId(
  priceId: string | null | undefined
): PriceLookup | null {
  if (!priceId) return null
  for (const plan of PAID_PLAN_IDS)
    for (const interval of ["monthly", "annual"] as const)
      if (planPriceId(plan, interval) === priceId)
        return { kind: "plan", plan, interval }
  for (const pack of TOPUP_PACK_IDS)
    if (packPriceId(pack) === priceId) return { kind: "pack", pack }
  return null
}

/** Which plans and packs have a price id on this deployment (the pricing page's CTAs). */
export function configuredOffers(): {
  plans: Record<PaidPlanId, Record<BillingInterval, boolean>>
  packs: Record<TopupPackId, boolean>
} {
  const plans = {} as Record<PaidPlanId, Record<BillingInterval, boolean>>
  for (const plan of PAID_PLAN_IDS)
    plans[plan] = {
      monthly: Boolean(planPriceId(plan, "monthly")),
      annual: Boolean(planPriceId(plan, "annual")),
    }
  const packs = {} as Record<TopupPackId, boolean>
  for (const pack of TOPUP_PACK_IDS) packs[pack] = Boolean(packPriceId(pack))
  return { plans, packs }
}
