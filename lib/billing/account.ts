import "server-only"

import { ObjectId } from "mongodb"

import { MODELS } from "@/generation/catalog"
import { getCollections } from "@/lib/db/collections"
import type { CreditBucket, LedgerReason } from "@/lib/db/schemas"

import { listLedgerEntries } from "./ledger"
import { ledgerEntryLabel } from "./ledger-labels"
import { priceFor } from "./price"
import { getPricingTable } from "./pricing-table"
import { planFor, type BillingInterval, type PlanId } from "./plans"
import { configuredOffers, isStripeConfigured } from "./stripe"

/**
 * Server reads for /pricing, /account and /account/billing. Plain,
 * serializable shapes, so server components hand them to client parts.
 */

export type BillingAccount = {
  email: string
  createdAt: string | null
  isAdmin: boolean
  plan: PlanId
  interval: BillingInterval | null
  /** The Stripe subscription status, when there is one. */
  status: string | null
  renewsAt: string | null
  cancelAtPeriodEnd: boolean
  credits: { subscription: number; topup: number; total: number }
  hasBillingProfile: boolean
}

/** The signed-in user's plan and balances, or null when the account is missing. */
export async function getBillingAccount(
  userId: string
): Promise<BillingAccount | null> {
  if (!ObjectId.isValid(userId)) return null
  const { users } = await getCollections()
  const user = await users.findOne(
    { _id: new ObjectId(userId) },
    {
      projection: {
        email: 1,
        createdAt: 1,
        role: 1,
        plan: 1,
        planRenewsAt: 1,
        subscription: 1,
        credits: 1,
        stripeCustomerId: 1,
      },
    }
  )
  if (!user) return null
  const subscription = user.subscription ?? null
  const subscriptionCredits = Math.max(0, user.credits?.subscription ?? 0)
  const topup = Math.max(0, user.credits?.topup ?? 0)
  return {
    email: user.email,
    createdAt: user.createdAt ? user.createdAt.toISOString() : null,
    isAdmin: user.role === "admin",
    plan: planFor(user.plan).id,
    interval: subscription?.interval ?? null,
    status: subscription?.status ?? null,
    renewsAt: user.planRenewsAt ? user.planRenewsAt.toISOString() : null,
    cancelAtPeriodEnd: subscription?.cancelAtPeriodEnd ?? false,
    credits: {
      subscription: subscriptionCredits,
      topup,
      total: subscriptionCredits + topup,
    },
    hasBillingProfile: Boolean(user.stripeCustomerId),
  }
}

export type LedgerRow = {
  id: string
  at: string
  label: string
  reason: LedgerReason
  bucket: CreditBucket
  delta: number
  balanceAfter: number
}

/** One page of the user's credit history, in plain words. */
export async function getLedgerPage(
  userId: string,
  cursor?: string | null,
  limit = 25
): Promise<{ rows: LedgerRow[]; nextCursor: string | null }> {
  const page = await listLedgerEntries(userId, { cursor, limit })
  return {
    rows: page.entries.map((entry) => ({
      id: entry._id.toHexString(),
      at: entry.createdAt.toISOString(),
      label: ledgerEntryLabel(entry),
      reason: entry.reason,
      bucket: entry.bucket,
      delta: entry.delta,
      balanceAfter: entry.balanceAfter,
    })),
    nextCursor: page.nextCursor,
  }
}

export type CostExample = {
  id: string
  /** e.g. "Z-Image Turbo image". */
  label: string
  credits: number
}

/** Typical runs, priced with the live rules, for "≈ N videos" lines. */
const EXAMPLES: readonly {
  id: string
  model: string
  label: string
  settings: Record<string, unknown>
}[] = [
  {
    id: "image",
    model: "z-image-turbo",
    label: "Z-Image Turbo images",
    settings: { resolution: "1k" },
  },
  {
    id: "video",
    model: "kling-3",
    label: "Kling 3.0 videos (5 s)",
    settings: { tier: "std", duration: 5 },
  },
  {
    id: "premium",
    model: "seedance-2.5",
    label: "Seedance 2.5 videos (720p, 5 s)",
    settings: { resolution: "720p", duration: 5 },
  },
]

/** What typical runs cost today; [] when prices are unavailable. */
export async function getCostExamples(): Promise<CostExample[]> {
  try {
    const rules = await getPricingTable()
    const out: CostExample[] = []
    for (const example of EXAMPLES) {
      if (!MODELS.some((entry) => entry.id === example.model)) continue
      const quote = priceFor(example.model, example.settings, [], rules)
      if (quote && quote.credits > 0)
        out.push({
          id: example.id,
          label: example.label,
          credits: quote.credits,
        })
    }
    return out
  } catch {
    return []
  }
}

/** Which offers checkout can sell right now (price ids set, key present). */
export function getOffers() {
  const offers = configuredOffers()
  return { ...offers, billingEnabled: isStripeConfigured() }
}

export type Offers = ReturnType<typeof getOffers>
