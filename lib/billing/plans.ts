import type { Surface } from "@/generation/catalog/types"

/**
 * Plans, top-up packs and the credit policy (brief §7, §8; decisions 13.14,
 * 13.15, 13.28, 13.39). Pure data, safe for client and server code. Paddle
 * price ids live in the server env (PADDLE_PRICE_*, lib/billing/paddle.ts),
 * never here.
 *
 * PROVISIONAL: every amount below is our proposal, grounded in costs
 * (decision 13.28), until the owner confirms the numbers at the Phase 5
 * checkpoint. Change them here and only here; the pricing page, checkout,
 * the webhook and the concurrency caps all read this file. The prices on the
 * Paddle dashboard must match `priceUsd` (checkout refuses a mismatch).
 */

export const PLAN_IDS = ["free", "starter", "plus", "ultra"] as const
export type PlanId = (typeof PLAN_IDS)[number]
export type PaidPlanId = Exclude<PlanId, "free">
export const PAID_PLAN_IDS: readonly PaidPlanId[] = ["starter", "plus", "ultra"]

export const INTERVALS = ["monthly", "annual"] as const
export type BillingInterval = (typeof INTERVALS)[number]

export const TOPUP_PACK_IDS = ["small", "medium", "large"] as const
export type TopupPackId = (typeof TOPUP_PACK_IDS)[number]

/** True while the owner has not confirmed the amounts (shown in docs, not to users). */
export const BILLING_AMOUNTS_PROVISIONAL = false // owner approved, 13.63

/**
 * The credit buckets' behaviour (decision 13.15), as config flags:
 * - `resetSubscriptionOnInvoice`: each paid subscription invoice sets the
 *   subscription bucket to the plan's allowance (false: adds it instead);
 * - `spendSubscriptionFirst`: debits take subscription credits first, then
 *   top-up credits (false: top-up first);
 * - `topupExpires`: top-up credits never expire (false); kept for the record;
 * - `clearSubscriptionOnEnd`: when a subscription ends, the subscription
 *   bucket goes to 0 and the account drops to Free;
 * - `annualAllowanceUpfront`: an annual invoice grants the year's credits
 *   (12 × the monthly allowance) at once, since it is paid once a year.
 */
export const CREDIT_POLICY = {
  resetSubscriptionOnInvoice: true,
  spendSubscriptionFirst: true,
  topupExpires: false,
  clearSubscriptionOnEnd: true,
  annualAllowanceUpfront: true,
} as const

/**
 * The /estimate guard (decision 13.13): a submit is refused with
 * PRICE_CHANGED when the estimate converts to more than our price × (1 +
 * tolerance). The estimate call is bounded so it never stalls a submit.
 */
export const ESTIMATE_GUARD = {
  tolerance: 0.02,
  timeoutMs: 4000,
  attempts: 1,
} as const

export type Concurrency = Readonly<Record<Surface, number>>

export type Plan = {
  id: PlanId
  name: string
  tagline: string
  /** Credits per month (paid plans); annual invoices grant 12× up front. */
  monthlyCredits: number
  /** USD per billing period: monthly, and the annual total (20% off 12 months). */
  priceUsd: { monthly: number; annual: number }
  /** Parallel generations per surface (brief §7). */
  concurrency: Concurrency
  /** Top-ups: credits per USD for this plan (higher plans get more). */
  topupCreditsPerUsd: number
  badge?: "Most popular" | "Best value"
  /** The plan the pricing page recommends (its CTA is the accent colour). */
  recommended?: boolean
  /** Feature bullets: only what the product does today (no "unlimited"). */
  features: readonly string[]
}

/** Annual billing: 20% off twelve monthly payments. */
export const ANNUAL_DISCOUNT = 0.2

function annual(monthlyUsd: number): number {
  return Math.round(monthlyUsd * 12 * (1 - ANNUAL_DISCOUNT) * 100) / 100
}

export const PLANS: Readonly<Record<PlanId, Plan>> = {
  free: {
    id: "free",
    name: "Free",
    tagline: "Try every model",
    monthlyCredits: 0,
    priceUsd: { monthly: 0, annual: 0 },
    concurrency: { image: 1, video: 1, audio: 1 },
    topupCreditsPerUsd: 100,
    features: [
      "Every image and video model",
      "1 generation at a time per type",
      "Buy credit packs any time",
      "Credits back on failed or blocked runs",
    ],
  },
  starter: {
    id: "starter",
    name: "Starter",
    tagline: "For getting started",
    monthlyCredits: 900,
    priceUsd: { monthly: 8.99, annual: annual(8.99) },
    concurrency: { image: 4, video: 2, audio: 2 },
    topupCreditsPerUsd: 100,
    features: [
      "900 credits every month",
      "Every image and video model",
      "4 image and 2 video generations at once",
      "Credit packs at $1 = 100 credits",
      "Credits back on failed or blocked runs",
    ],
  },
  plus: {
    id: "plus",
    name: "Plus",
    tagline: "For everyday creators",
    monthlyCredits: 2780,
    priceUsd: { monthly: 26.99, annual: annual(26.99) },
    concurrency: { image: 8, video: 6, audio: 4 },
    topupCreditsPerUsd: 102,
    badge: "Most popular",
    recommended: true,
    features: [
      "2,780 credits every month",
      "Every image and video model",
      "8 image and 6 video generations at once",
      "Credit packs at $1 = 102 credits",
      "Credits back on failed or blocked runs",
    ],
  },
  ultra: {
    id: "ultra",
    name: "Ultra",
    tagline: "For high-volume work",
    monthlyCredits: 7630,
    priceUsd: { monthly: 71.99, annual: annual(71.99) },
    concurrency: { image: 12, video: 8, audio: 6 },
    topupCreditsPerUsd: 105,
    badge: "Best value",
    features: [
      "7,630 credits every month",
      "Every image and video model",
      "12 image and 8 video generations at once",
      "Credit packs at $1 = 105 credits",
      "Credits back on failed or blocked runs",
    ],
  },
}

export type TopupPack = {
  id: TopupPackId
  name: string
  priceUsd: number
}

export const TOPUP_PACKS: Readonly<Record<TopupPackId, TopupPack>> = {
  small: { id: "small", name: "Small pack", priceUsd: 10 },
  medium: { id: "medium", name: "Medium pack", priceUsd: 25 },
  large: { id: "large", name: "Large pack", priceUsd: 50 },
}

export function isPlanId(value: unknown): value is PlanId {
  return (PLAN_IDS as readonly unknown[]).includes(value)
}

export function isPaidPlanId(value: unknown): value is PaidPlanId {
  return (PAID_PLAN_IDS as readonly unknown[]).includes(value)
}

export function isInterval(value: unknown): value is BillingInterval {
  return (INTERVALS as readonly unknown[]).includes(value)
}

export function isTopupPackId(value: unknown): value is TopupPackId {
  return (TOPUP_PACK_IDS as readonly unknown[]).includes(value)
}

/** The plan a user is on; unknown values read as Free. */
export function planFor(plan: unknown): Plan {
  return isPlanId(plan) ? PLANS[plan] : PLANS.free
}

/** Parallel generations for a plan and surface (brief §7). */
export function concurrencyFor(plan: unknown, surface: Surface): number {
  return planFor(plan).concurrency[surface]
}

/** Credits one paid invoice sets the subscription bucket to. */
export function planAllowance(plan: PlanId, interval: BillingInterval): number {
  const monthly = PLANS[plan].monthlyCredits
  return interval === "annual" && CREDIT_POLICY.annualAllowanceUpfront
    ? monthly * 12
    : monthly
}

/** Credits a top-up pack grants to a user on `plan`. */
export function topupCredits(pack: TopupPackId, plan: unknown): number {
  return Math.floor(
    TOPUP_PACKS[pack].priceUsd * planFor(plan).topupCreditsPerUsd
  )
}

/** The per-month equivalent of the annual price. */
export function annualPerMonth(plan: PlanId): number {
  return Math.round((PLANS[plan].priceUsd.annual / 12) * 100) / 100
}

/** What annual billing saves over twelve monthly payments. */
export function annualSavings(plan: PlanId): number {
  const { monthly, annual: yearly } = PLANS[plan].priceUsd
  return Math.round((monthly * 12 - yearly) * 100) / 100
}

/** Credits per USD a plan's subscription gives, by interval. */
export function subscriptionCreditsPerUsd(
  plan: PaidPlanId,
  interval: BillingInterval
): number {
  const { monthly, annual: yearly } = PLANS[plan].priceUsd
  return interval === "annual"
    ? (PLANS[plan].monthlyCredits * 12) / yearly
    : PLANS[plan].monthlyCredits / monthly
}

const USD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})

/** "$10", "$22.40". */
export function formatUsd(amount: number): string {
  const text = USD.format(amount)
  return /\.\d$/.test(text) ? `${text}0` : text
}

/** The plans in display order. */
export const PLAN_ORDER: readonly PlanId[] = [
  "free",
  "starter",
  "plus",
  "ultra",
]
